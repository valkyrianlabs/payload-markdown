import type { Element, ElementContent } from 'hast'
import type { ContainerDirective } from 'mdast-util-directive'

import type { DiagnosticPlace } from '../../core/diagnostics.js'
import type { DocEntry } from '../../core/renderData.js'
import type { MarkdownRenderConfig } from '../../types/core.js'
import type { DocsReport } from '../docs/model.js'
import type { DirectiveFinalizeHelpers, DirectiveReport } from '../types.js'

import { parseBindingBoolean } from '../docs/binding.js'
import { GENERIC_DOCS_KIND, resolveDocsKind } from '../docs/kinds.js'
import { readIdOverride } from '../docs/model.js'
import { collapseWhitespace } from '../docs/text.js'
import { markdownToPlainText } from '../inline/hast.js'
import { getDirectiveLabelOrAttribute } from '../labels.js'
import { applyDirectivePalette } from '../palette.js'
import { resolveDirectiveTheme } from '../themes.js'
import { defineDirective } from '../types.js'
import { getBlockIdLintReports } from './related.js'

/**
 * `:::index{kind="command"}`: a generated index of the page's reference
 * entries (`docs-table` rows and standalone `:::entry` blocks), like
 * Doxygen's member index or deprecated list (proposal 7.8). It is closed
 * immediately, like `:::toc`, and built in `finalizeHast`, once every entry
 * has its final id. Page scope only: indexing a whole docs set needs the
 * host (pmdocs) and is not part of this directive yet.
 */

export const INDEX_SORTS = ['source', 'name'] as const

export const INDEX_DIAGNOSTIC_CODES = ['index-empty', 'index-has-content'] as const

/** How `:::index` selects and renders entries (the spec's `index.rules`). */
export const INDEX_SPEC_RULES = [
  ':::index lists the reference entries of the page (docs-table rows and standalone :::entry blocks, in document order; synthetic tree parents are left out) as links to their row ids, the name as code and the summary as plain text. It is closed right after its marker; authored content inside renders after the list (index-has-content).',
  'kind="a, b" keeps entries whose kind is one of the values; a table kind name stands for its row kind (commands = command). since="x" keeps entries whose since field equals x. deprecated keeps entries whose deprecated field is set (not blank, not the kind\'s empty mark, not false). Filters combine.',
  'sort="source" (default) keeps document order; sort="name" sorts by name. When the matches come from more than one table, they are grouped under each table\'s caption (standalone entries form one group without a caption); groups always stay in the order they first appear in the document, and sort="name" sorts the items within each group.',
  'A summary is shown as plain text: inline Markdown and inline directives (:since[…], :kbd[…], :ref[…], …) are reduced to their text, as everywhere text is derived.',
  'No match renders a "No entries." line and reports index-empty (info). Page scope only: entries of other pages are not listed.',
]

const INDEX_STORE_KEY = 'index'
const INDEX_EMPTY_TEXT = 'No entries.'
const DEFAULT_INDEX_LABEL = 'Index'

const INDEX_CONTENT_MESSAGE =
  'Directive "index" contains authored content; it is rendered after the generated index. Close ":::index" with ":::" on the next line.'
const INDEX_EMPTY_MESSAGE = 'Directive "index" matches no reference entries on this page; it renders "No entries."'

type IndexSort = (typeof INDEX_SORTS)[number]

type IndexModel = {
  deprecated: boolean
  id?: string
  kinds?: string[]
  palette?: string
  place?: DiagnosticPlace
  since?: string
  sort: IndexSort
  theme?: string
  title?: string
}

function getStringAttribute(node: ContainerDirective, name: string): string | undefined {
  const value = node.attributes?.[name]

  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/** `kind="command, option"`: the listed kinds; omitted or empty: every kind. */
function parseKinds(value: string | undefined): string[] | undefined {
  const kinds = (value ?? '')
    .split(',')
    .map((kind) => kind.trim())
    .filter(Boolean)

  return kinds.length > 0 ? kinds : undefined
}

function parseSort(value: string | undefined): IndexSort {
  return value === 'name' ? 'name' : 'source'
}

function buildModel(node: ContainerDirective, diagnostics: DocsReport[]): IndexModel {
  const place = node.data?.vlPlace
  const id = readIdOverride(getStringAttribute(node, 'id'), 'index', place, diagnostics)
  const kinds = parseKinds(getStringAttribute(node, 'kind'))
  const since = getStringAttribute(node, 'since')
  const deprecated = node.attributes?.deprecated
  const palette = getStringAttribute(node, 'palette')
  const theme = getStringAttribute(node, 'theme')
  const title = getDirectiveLabelOrAttribute(node, 'title')

  return {
    deprecated: typeof deprecated === 'string' && parseBindingBoolean(deprecated) === true,
    ...(id ? { id } : {}),
    ...(kinds ? { kinds } : {}),
    ...(palette ? { palette } : {}),
    ...(place ? { place } : {}),
    ...(since ? { since } : {}),
    sort: parseSort(getStringAttribute(node, 'sort')),
    ...(theme ? { theme } : {}),
    ...(title ? { title } : {}),
  }
}

/* Matching entries */

const FALSE_WORDS = new Set(['false', 'no', 'off'])

function fieldText(entry: DocEntry, key: string): string | undefined {
  const value = entry.values[key] ?? entry.fields[key]

  return value === undefined ? undefined : collapseWhitespace(value)
}

/** A `deprecated` field that says something: not blank, not the kind's "no value" mark, not false. */
function isDeprecated(entry: DocEntry, config: MarkdownRenderConfig): boolean {
  const value = fieldText(entry, 'deprecated')
  if (!value) return false

  const kind = resolveDocsKind(entry.table?.kind ?? GENERIC_DOCS_KIND, config.docs) ?? resolveDocsKind(GENERIC_DOCS_KIND, config.docs)

  return !kind?.empty.includes(value) && !FALSE_WORDS.has(value.toLowerCase())
}

/**
 * Whether an entry's kind is one of `kinds`: the entry kind itself
 * (`command`), or a table kind standing for its row kind (`commands`).
 */
function matchesKind(entry: DocEntry, kinds: readonly string[], config: MarkdownRenderConfig): boolean {
  return kinds.some((kind) => kind === entry.kind || resolveDocsKind(kind, config.docs)?.entry === entry.kind)
}

/** The entries an index lists, in document order (sorting is per group, see `indexBody`). */
function filterIndexEntries(
  entries: readonly DocEntry[],
  model: Pick<IndexModel, 'deprecated' | 'kinds' | 'since'>,
  config: MarkdownRenderConfig,
): DocEntry[] {
  return entries.filter(
    (entry) =>
      !entry.synthetic &&
      (!model.kinds || matchesKind(entry, model.kinds, config)) &&
      (!model.since || fieldText(entry, 'since') === model.since) &&
      (!model.deprecated || isDeprecated(entry, config)),
  )
}

/** The entries an index lists, as one sorted list (ignoring groups). */
export function selectIndexEntries(
  entries: readonly DocEntry[],
  model: Pick<IndexModel, 'deprecated' | 'kinds' | 'since' | 'sort'>,
  config: MarkdownRenderConfig = {},
): DocEntry[] {
  return sortEntries(filterIndexEntries(entries, model, config), model.sort)
}

function sortEntries(entries: readonly DocEntry[], sort: IndexSort): DocEntry[] {
  return sort === 'name' ? sortByName(entries) : [...entries]
}

function sortByName(entries: readonly DocEntry[]): DocEntry[] {
  return [...entries].sort((left, right) => left.name.localeCompare(right.name, 'en', { numeric: true, sensitivity: 'base' }))
}

/** Matches grouped by the table they come from (standalone entries form one group), in order of first match. */
function groupBySource(entries: readonly DocEntry[]): Array<{ caption?: string; entries: DocEntry[] }> {
  const groups = new Map<object | string, { caption?: string; entries: DocEntry[] }>()

  for (const entry of entries) {
    const key = entry.table ?? 'standalone'
    let group = groups.get(key)

    if (!group) {
      group = { ...(entry.table?.caption ? { caption: entry.table.caption } : {}), entries: [] }
      groups.set(key, group)
    }

    group.entries.push(entry)
  }

  return [...groups.values()]
}

/* hast */

function element(tagName: string, properties: Element['properties'], children: ElementContent[]): Element {
  return { type: 'element', children, properties, tagName }
}

function text(value: string): ElementContent {
  return { type: 'text', value }
}

function indexItem(entry: DocEntry): Element {
  // Plain text as the inline roles derive it (`:since[2.4]` reads "2.4", not its source).
  const summary = entry.summary ? markdownToPlainText(entry.summary) : ''

  return element('li', { className: ['vl-md-index-item'], dataKind: entry.kind }, [
    element('a', { className: ['vl-md-index-link'], href: `#${entry.id}` }, [element('code', {}, [text(entry.name)])]),
    ...(summary ? [text(' — '), element('span', { className: ['vl-md-index-summary'] }, [text(summary)])] : []),
  ])
}

function indexList(entries: readonly DocEntry[]): Element {
  return element('ul', { className: ['vl-md-index-list'], role: 'list' }, entries.map(indexItem))
}

/** Groups in document order (from entries in document order); `sort` orders the items of each group. */
function indexBody(entries: readonly DocEntry[], sort: IndexSort): Element[] {
  if (entries.length === 0) return [element('p', { className: ['vl-md-index-empty'] }, [text(INDEX_EMPTY_TEXT)])]

  const groups = groupBySource(entries)
  if (groups.length === 1) return [indexList(sortEntries(entries, sort))]

  return groups.map((group) =>
    element('div', { className: ['vl-md-index-group'] }, [
      ...(group.caption ? [element('p', { className: ['vl-md-index-group-title'] }, [text(group.caption)])] : []),
      indexList(sortEntries(group.entries, sort)),
    ]),
  )
}

function finalizeIndexHast(node: Element, config: MarkdownRenderConfig, helpers: DirectiveFinalizeHelpers) {
  const index = node.properties.dataVlIndex
  const model = typeof index === 'string' ? (helpers.store.get(INDEX_STORE_KEY) as IndexModel[] | undefined)?.[Number(index)] : undefined
  if (!model) return

  const entries = filterIndexEntries(helpers.entries, model, config)
  const theme = resolveDirectiveTheme('index', model.theme, config.themes)
  const [id] = model.id ? helpers.reserveIds([model.id]) : []

  if (entries.length === 0)
    helpers.report({ code: 'index-empty', message: INDEX_EMPTY_MESSAGE, ...(model.place ? { place: model.place } : {}), severity: 'info' })

  node.properties = {
    ...(id ? { id } : {}),
    ariaLabel: model.title ?? DEFAULT_INDEX_LABEL,
    className: helpers.mergeClassNames('not-prose', theme.hookClassName, theme.modifierClassName, theme.classes),
    dataDirective: 'index',
    ...(model.palette ? { dataPalette: model.palette } : {}),
    dataTheme: theme.name,
    dataVlLayout: 'index',
  }
  applyDirectivePalette(node, config)
  // Authored content is never dropped: it follows the index (index-has-content).
  node.children = [
    ...(model.title ? [element('p', { className: ['vl-md-index-title'] }, [text(model.title)])] : []),
    ...indexBody(entries, model.sort),
    ...node.children,
  ]
}

export const indexDirective = defineDirective({
  name: 'index',
  allowedAttributes: ['kind', 'since', 'deprecated', 'sort', 'title', 'theme', 'palette', 'id'],
  attributeTypes: {
    deprecated: { type: 'boolean' },
    palette: { type: 'palette' },
  },
  attributeValues: {
    sort: INDEX_SORTS,
  },
  container: {
    labelAttribute: 'title',
  },
  defaultAttributes: {
    sort: 'source',
  },
  description:
    'Generated index of the reference entries on this page (docs-table rows and :::entry blocks), filtered by kind, since and deprecated: links to the entries with their summaries. Closed immediately, like :::toc.',
  editor: {
    detail: 'Index of reference entries',
    label: 'Index',
    snippet: ':::index{kind="${command}"}\n:::\n${}',
    snippets: [
      {
        detail: 'Everything deprecated on this page',
        label: ':::index (deprecated)',
        snippet: ':::index[${Deprecated}]{deprecated}\n:::\n${}',
      },
    ],
  },
  finalizeHast: finalizeIndexHast,
  kind: 'index',
  lint: {
    // Reported at the marker, as the renderer does.
    close: (frame) =>
      frame.hasContent
        ? [{ code: 'index-has-content', column: frame.column ?? 1, line: frame.line, message: INDEX_CONTENT_MESSAGE }]
        : [],
    open: ({ attributes, frame }) => getBlockIdLintReports('index', attributes, { column: frame.column ?? 1, line: frame.line }),
  },
  public: true,
  sanitize: {
    // Pipeline marker only: which stored index the element is.
    nav: ['dataVlIndex'],
  },
  supportsAttributes: true,
  tagName: 'nav',
  themeAttributes: {
    theme: 'index',
  },
  transformMdast(node, context) {
    const list = (context.store.get(INDEX_STORE_KEY) as IndexModel[] | undefined) ?? []

    list.push(buildModel(node, []))
    context.store.set(INDEX_STORE_KEY, list)

    const data = (node.data ??= {}) as { hProperties?: Record<string, unknown> }

    data.hProperties = { ...(data.hProperties ?? {}), dataVlIndex: String(list.length - 1) }
  },
  validateAttributes({ attributes }) {
    const { sort } = attributes

    return typeof sort === 'string' && !(INDEX_SORTS as readonly string[]).includes(sort.trim())
      ? [`Unsupported index sort "${sort}". Falling back to "source".`]
      : []
  },
  validateMdast(node) {
    const diagnostics: DocsReport[] = []

    buildModel(node, diagnostics)

    const reports: DirectiveReport[] = [...diagnostics]

    if (node.children.length > 0) reports.push({ code: 'index-has-content', message: INDEX_CONTENT_MESSAGE })

    return reports
  },
})
