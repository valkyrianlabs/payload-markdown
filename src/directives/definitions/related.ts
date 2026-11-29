import type { Element, ElementContent, Text } from 'hast'
import type { Link, List, ListItem, Nodes } from 'mdast'
import type { ContainerDirective } from 'mdast-util-directive'

import type { DiagnosticPlace } from '../../core/diagnostics.js'
import type { MarkdownRenderConfig } from '../../types/core.js'
import type { DocsReport } from '../docs/model.js'
import type { DirectiveFinalizeHelpers, DirectiveLintReport, DirectiveRenderStore, DirectiveReport } from '../types.js'

import { readIdOverride } from '../docs/model.js'
import { phrasingToComparable } from '../docs/text.js'
import { getDirectiveLabelOrAttribute } from '../labels.js'
import { applyDirectivePalette } from '../palette.js'
import { resolveDirectiveTheme } from '../themes.js'
import { defineDirective } from '../types.js'

/**
 * `:::related[Title]`: an ordinary Markdown list of links rendered as uniform
 * compact cards (proposal 7.8). Each item of a list directly inside the block
 * is one card: the first link of its first paragraph is the card's title and
 * target, everything else in the item is the description. The source stays a
 * plain list (it reads as one on GitHub), and the links stay ordinary links,
 * so they are in the render result's `links` like any other.
 *
 * The host's `resolve.page(href)` fills in a title when the link text is empty
 * or just the URL, and a description when the item has none.
 */

export const DEFAULT_RELATED_TITLE = 'Related'

/** Syntax diagnostics (renderer and linter alike). */
const RELATED_SYNTAX_CODES = ['related-no-links', 'related-item-no-link'] as const

/** Every `related` code; `related-resolve-failed` is a render-time problem of the host's `resolve.page`. */
export const RELATED_DIAGNOSTIC_CODES = [...RELATED_SYNTAX_CODES, 'related-resolve-failed'] as const

/** How `:::related` reads its content (the spec's `related.rules`). */
export const RELATED_SPEC_RULES = [
  'Each item of a list directly inside :::related is one card. The first link of the item\'s first paragraph is the card\'s title and target; the rest of the item (its first paragraph without the link, a leading "—", "–", "-" or ":" dropped, and any further blocks) is the description. Reference-style links count as text.',
  'The [Title] (or title="…") is a label, default "Related": it is not a heading and never enters the TOC or heading ids.',
  'An item without a link renders as a plain item (related-item-no-link). A block whose lists have no link at all renders its content as is (related-no-links). Other Markdown in the block renders in place.',
  'The links stay ordinary Markdown links (they are in the render result\'s links). resolve.page(href) in the render config, given the URL as authored, supplies the title when the link text is empty or the URL itself, and the description when the item has none; without it, or when it returns nothing, the card shows what was authored. A lookup that throws is related-resolve-failed (a warning at the item\'s line; render time only, so the editor linter and the checker never report it).',
]

const RELATED_STORE_KEY = 'related'
const RELATED_ELEMENTS_STORE_KEY = 'related-elements'
const RELATED_PAGES_STORE_KEY = 'related-pages'

const NO_LINKS_MESSAGE =
  'Directive "related" has no list of links; its content is rendered as is. Write one list item per link: "- [Title](/path) Description."'
const ITEM_NO_LINK_MESSAGE =
  'This "related" list item has no link and is rendered as a plain item. Start the item with a link: "- [Title](/path) Description."'

type RelatedItem = {
  /** The link text (plain) is empty or the URL itself: the resolver may supply a title. */
  needsTitle: boolean
  /** Source position of the list item (where a failed lookup is reported). */
  place?: DiagnosticPlace
  /** The link's URL as authored (the value `resolve.page` receives). */
  url: string
}

type RelatedModel = {
  diagnostics: DirectiveReport[]
  id?: string
  /** Linked items in document order; the hast stage matches them by index. */
  items: RelatedItem[]
  palette?: string
  theme?: string
  title: string
}

/** A card built by `applyHast`, for `finalizeHast` to complete from the resolver. */
type RelatedCard = {
  card: Element
  hasDescription: boolean
  item: RelatedItem
  link: Element
}

type ModelData = { vlRelatedModel?: RelatedModel }

function placeOf(node: { position?: { start: { column: number; line: number } } }): DiagnosticPlace | undefined {
  const start = node.position?.start

  return start ? { column: start.column, line: start.line } : undefined
}

function getStringAttribute(node: ContainerDirective, name: string): string | undefined {
  const value = node.attributes?.[name]

  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function findFirstLink(nodes: readonly Nodes[]): Link | undefined {
  for (const node of nodes) {
    if (node.type === 'link') return node
    if ('children' in node) {
      const found = findFirstLink(node.children as Nodes[])
      if (found) return found
    }
  }

  return undefined
}

/** The item's card link: the first link of its first paragraph (a reference-style link is plain text here). */
export function findRelatedItemLink(item: ListItem): Link | undefined {
  const first = item.children[0]

  return first?.type === 'paragraph' ? findFirstLink(first.children) : undefined
}

/** Lists directly inside the block (lists nested in other directives are content). */
export function getRelatedLists(children: readonly Nodes[]): List[] {
  return children.filter((child): child is List => child.type === 'list')
}

/** Comparable form of a URL or a link text: no scheme, no trailing slash. */
function bareUrl(value: string): string {
  return value
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:(?:\/\/)?/i, '')
    .replace(/\/+$/, '')
}

function needsTitle(link: Link): boolean {
  const text = phrasingToComparable(link.children)

  return !text || bareUrl(text) === bareUrl(link.url)
}

function addProperties(node: { data?: unknown }, properties: Record<string, unknown>) {
  const data = (node.data ??= {}) as { hProperties?: Record<string, unknown> }

  data.hProperties = { ...(data.hProperties ?? {}), ...properties }
}

/**
 * Item diagnostics for a block whose lists have at least one link, or the
 * one block diagnostic when none has. Shared by the renderer (on the
 * compiled tree) and the editor linter (on the top-level lists it sees).
 */
export function getRelatedListReports(
  lists: readonly List[],
  place: DiagnosticPlace | undefined,
): Array<{ code: (typeof RELATED_SYNTAX_CODES)[number]; message: string; place?: DiagnosticPlace }> {
  const items = lists.flatMap((list) => list.children)

  if (!items.some((item) => findRelatedItemLink(item)))
    return [{ code: 'related-no-links', message: NO_LINKS_MESSAGE, ...(place ? { place } : {}) }]

  return items
    .filter((item) => !findRelatedItemLink(item))
    .map((item) => ({ code: 'related-item-no-link' as const, message: ITEM_NO_LINK_MESSAGE, ...(placeOf(item) ? { place: placeOf(item) } : {}) }))
}

function getModel(node: ContainerDirective): RelatedModel {
  const data = (node.data ??= {}) as ModelData
  if (data.vlRelatedModel) return data.vlRelatedModel

  const place = node.data?.vlPlace
  const lists = getRelatedLists(node.children as Nodes[])
  const idReports: DocsReport[] = []
  const id = readIdOverride(getStringAttribute(node, 'id'), 'related', place, idReports)
  const items = lists.flatMap((list) =>
    list.children.flatMap((item) => {
      const link = findRelatedItemLink(item)

      return link ? [{ link, place: placeOf(item) ?? place }] : []
    }),
  )

  const model: RelatedModel = {
    diagnostics: [...idReports, ...getRelatedListReports(lists, place)],
    ...(id ? { id } : {}),
    items: items.map(({ link, place: itemPlace }) => ({
      needsTitle: needsTitle(link),
      ...(itemPlace ? { place: itemPlace } : {}),
      url: link.url,
    })),
    ...(getStringAttribute(node, 'palette') ? { palette: getStringAttribute(node, 'palette') } : {}),
    ...(getStringAttribute(node, 'theme') ? { theme: getStringAttribute(node, 'theme') } : {}),
    title: getDirectiveLabelOrAttribute(node, 'title') ?? DEFAULT_RELATED_TITLE,
  }

  data.vlRelatedModel = model

  return model
}

/** `invalid-id` for the linter (the same check on the marker's attributes). */
export function getBlockIdLintReports(
  name: string,
  attributes: Record<string, boolean | string>,
  place: DiagnosticPlace,
): DirectiveLintReport[] {
  const value = attributes.id
  const reports: DocsReport[] = []

  readIdOverride(typeof value === 'string' ? value : undefined, name, place, reports)

  return reports.map((report) => ({ code: report.code, column: place.column, line: place.line, message: report.message }))
}

/* hast stage (after sanitizing) */

function isElement(node: ElementContent | undefined): node is Element {
  return node?.type === 'element'
}

function isBlank(node: ElementContent): boolean {
  return node.type === 'text' && !node.value.trim()
}

const BLOCK_TAGS = new Set(['blockquote', 'div', 'dl', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'ol', 'p', 'pre', 'section', 'table', 'ul'])

function element(tagName: string, className: string, children: ElementContent[]): Element {
  return { type: 'element', children, properties: { className: [className] }, tagName }
}

function text(value: string): Text {
  return { type: 'text', value }
}

/** Removes the marked link from `nodes` (depth first), dropping wrappers it leaves empty. */
function takeLink(nodes: ElementContent[]): Element | undefined {
  for (let index = 0; index < nodes.length; ++index) {
    const node = nodes[index]
    if (!isElement(node)) continue

    if (node.tagName === 'a' && 'dataVlRelatedLink' in node.properties) {
      nodes.splice(index, 1)
      return node
    }

    const found = takeLink(node.children)

    if (found) {
      if (node.children.every(isBlank)) nodes.splice(index, 1)
      return found
    }
  }

  return undefined
}

/** Drops whitespace and a leading separator ("—", "–", "-", ":") before the description. */
function trimDescriptionStart(nodes: ElementContent[]): ElementContent[] {
  const out = [...nodes]

  while (out.length > 0 && isBlank(out[0])) out.shift()

  const first = out[0]

  if (first?.type === 'text') {
    const value = first.value.replace(/^\s*(?:[—–:|-]\s+|[—–:]\s*)?/, '')
    if (value) out[0] = { ...first, value }
    else out.shift()
  }

  while (out.length > 0 && isBlank(out[out.length - 1])) out.pop()

  return out
}

/** The item's inline run (its first paragraph, or the leading inline nodes of a tight item) and its other blocks. */
function splitItem(children: ElementContent[]): { blocks: ElementContent[]; inline: ElementContent[] } {
  const start = children.findIndex((child) => !isBlank(child))
  const first = children[start]

  if (isElement(first) && first.tagName === 'p') return { blocks: children.slice(start + 1), inline: [...first.children] }

  const end = children.findIndex((child) => isElement(child) && BLOCK_TAGS.has(child.tagName))

  return end < 0 ? { blocks: [], inline: [...children] } : { blocks: children.slice(end), inline: children.slice(0, end) }
}

function buildCard(item: Element, related: RelatedItem): RelatedCard | undefined {
  const { blocks, inline } = splitItem(item.children)
  const link = takeLink(inline)
  if (!link) return undefined

  const rest = trimDescriptionStart(inline)
  const otherBlocks = blocks.filter((block) => !isBlank(block))
  const description: ElementContent[] = [
    ...(rest.length > 0 ? [element('p', 'vl-md-related-summary', rest)] : []),
    ...otherBlocks,
  ]

  delete link.properties.dataVlRelatedLink
  link.properties.className = ['vl-md-related-link']

  item.properties = { className: ['vl-md-related-item'] }
  item.children = [
    link,
    ...(description.length > 0 ? [element('div', 'vl-md-related-description', description)] : []),
  ]

  return { card: item, hasDescription: description.length > 0, item: related, link }
}

function buildList(list: Element, model: RelatedModel, cards: RelatedCard[]) {
  delete list.properties.dataVlRelatedList
  list.properties = { ...list.properties, className: ['not-prose', 'vl-md-related-list'], role: 'list' }

  for (const child of list.children) {
    if (!isElement(child) || child.tagName !== 'li') continue

    const index = child.properties.dataVlRelatedItem
    const related = typeof index === 'string' ? model.items[Number(index)] : undefined
    const card = related ? buildCard(child, related) : undefined

    if (card) cards.push(card)
    else child.properties = { className: ['vl-md-related-item', 'vl-md-related-item--plain'] }
  }
}

function getElementModels(store: DirectiveRenderStore): WeakMap<Element, RelatedCard[]> {
  let map = store.get(RELATED_ELEMENTS_STORE_KEY) as undefined | WeakMap<Element, RelatedCard[]>

  if (!map) {
    map = new WeakMap()
    store.set(RELATED_ELEMENTS_STORE_KEY, map)
  }

  return map
}

function applyRelatedHast(
  node: Element,
  config: MarkdownRenderConfig,
  helpers: { mergeClassNames: (...values: Array<string | undefined>) => string[]; reserveIds: (bases: string[]) => string[]; store: DirectiveRenderStore },
) {
  const index = node.properties.dataVlRelated
  const model = typeof index === 'string' ? (helpers.store.get(RELATED_STORE_KEY) as RelatedModel[] | undefined)?.[Number(index)] : undefined
  if (!model) return

  const theme = resolveDirectiveTheme('related', model.theme, config.themes)
  const [id] = model.id ? helpers.reserveIds([model.id]) : []
  const cards: RelatedCard[] = []

  for (const child of node.children)
    if (isElement(child) && (child.tagName === 'ul' || child.tagName === 'ol') && 'dataVlRelatedList' in child.properties)
      buildList(child, model, cards)

  node.properties = {
    ...(id ? { id } : {}),
    ariaLabel: model.title,
    className: helpers.mergeClassNames(theme.hookClassName, theme.modifierClassName, theme.classes),
    dataDirective: 'related',
    ...(model.palette ? { dataPalette: model.palette } : {}),
    dataTheme: theme.name,
    dataVlLayout: 'related',
  }
  applyDirectivePalette(node, config)
  node.children = [element('p', 'vl-md-related-title', [text(model.title)]), ...node.children]

  getElementModels(helpers.store).set(node, cards)
}

type ResolvedPage = { description?: string; title?: string } | null | undefined

/** One lookup per URL and render, however many cards link to it. */
function lookupPage(store: DirectiveRenderStore, resolver: NonNullable<NonNullable<MarkdownRenderConfig['resolve']>['page']>, url: string) {
  let pages = store.get(RELATED_PAGES_STORE_KEY) as Map<string, Promise<ResolvedPage>> | undefined

  if (!pages) {
    pages = new Map()
    store.set(RELATED_PAGES_STORE_KEY, pages)
  }

  let page = pages.get(url)

  if (!page) {
    page = Promise.resolve().then(() => resolver(url))
    pages.set(url, page)
  }

  return page
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

async function finalizeRelatedHast(node: Element, config: MarkdownRenderConfig, helpers: DirectiveFinalizeHelpers) {
  const resolver = config.resolve?.page
  const cards = getElementModels(helpers.store).get(node)
  if (!resolver || !cards) return

  await Promise.all(
    cards
      .filter((card) => card.item.needsTitle || !card.hasDescription)
      .map(async (card) => {
        let page: ResolvedPage

        try {
          page = await lookupPage(helpers.store, resolver, card.item.url)
        } catch (error) {
          helpers.report({
            code: 'related-resolve-failed',
            message: `resolve.page failed for "${card.item.url}" (${error instanceof Error ? error.message : String(error)}); the card shows what was authored.`,
            ...(card.item.place ? { place: card.item.place } : {}),
          })
          return
        }

        const title = nonEmpty(page?.title)
        const description = nonEmpty(page?.description)

        if (card.item.needsTitle && title) card.link.children = [text(title)]

        if (!card.hasDescription && description)
          card.card.children.push(
            element('div', 'vl-md-related-description', [element('p', 'vl-md-related-summary', [text(description)])]),
          )
      }),
  )
}

export const relatedDirective = defineDirective({
  name: 'related',
  allowedAttributes: ['title', 'theme', 'palette', 'id'],
  applyHast(node, config, helpers) {
    applyRelatedHast(node, config, helpers)
  },
  attributeTypes: {
    palette: { type: 'palette' },
  },
  container: {
    labelAttribute: 'title',
  },
  defaultAttributes: {
    title: DEFAULT_RELATED_TITLE,
  },
  description:
    'A list of links rendered as compact cards: each list item is one card, its first link the title and target, the rest of the item the description. The [Title] is a label (default "Related"), not a heading.',
  editor: {
    detail: 'Related links as cards',
    label: 'Related',
    snippet: ':::related\n- [${Title}](${/path}) ${What the reader finds there.}\n- [${Title}](${/path})\n:::\n${}',
  },
  finalizeHast: finalizeRelatedHast,
  kind: 'related',
  lint: {
    block({ frame, node }) {
      if (node.type === 'list') ((frame.state ??= { lists: [] }) as RelatedLintState).lists.push(node)

      return []
    },
    close(frame) {
      const state = (frame.state ?? { lists: [] }) as RelatedLintState

      return getRelatedListReports(state.lists, { column: frame.column ?? 1, line: frame.line }).map(toLintReport)
    },
    open({ attributes, frame }) {
      frame.state = { lists: [] } satisfies RelatedLintState

      return getBlockIdLintReports('related', attributes, { column: frame.column ?? 1, line: frame.line })
    },
  },
  public: true,
  sanitize: {
    // Pipeline markers only: which list, item and link become a card.
    a: ['dataVlRelatedLink'],
    li: ['dataVlRelatedItem'],
    nav: ['dataVlRelated'],
    ol: ['dataVlRelatedList'],
    ul: ['dataVlRelatedList'],
  },
  supportsAttributes: true,
  tagName: 'nav',
  themeAttributes: {
    theme: 'related',
  },
  transformMdast(node, context) {
    const model = getModel(node)
    const list = (context.store.get(RELATED_STORE_KEY) as RelatedModel[] | undefined) ?? []

    list.push(model)
    context.store.set(RELATED_STORE_KEY, list)
    addProperties(node, { dataVlRelated: String(list.length - 1) })

    if (model.items.length === 0) return

    let index = 0

    for (const child of getRelatedLists(node.children as Nodes[])) {
      addProperties(child, { dataVlRelatedList: '' })

      for (const item of child.children) {
        const link = findRelatedItemLink(item)
        if (!link) continue

        addProperties(item, { dataVlRelatedItem: String(index++) })
        addProperties(link, { dataVlRelatedLink: '' })
      }
    }
  },
  validateMdast(node) {
    return getModel(node).diagnostics
  },
})

type RelatedLintState = { lists: List[] }

function toLintReport(report: { code: string; message: string; place?: DiagnosticPlace }): DirectiveLintReport {
  return {
    code: report.code,
    message: report.message,
    ...(report.place ? { column: report.place.column, line: report.place.line } : {}),
  }
}
