import type { Element, ElementContent } from 'hast'
import type { Code } from 'mdast'
import type { LeafDirective } from 'mdast-util-directive'
import type { Position } from 'unist'

import type { DocEntry, DocEntryTable } from '../../core/renderData.js'
import type { DocsTableModel } from '../docs/model.js'
import type { DirectiveLintReport, DirectiveMessageSink, DirectiveRenderStore } from '../types.js'
import type { UsagePiece, UsageReport, UsageSynopsis } from '../usageSynopsis.js'

import { getUnknownAttributeWarnings } from '../attributeDiagnostics.js'
import { parseDirectiveAttributesDetailed, readDirectiveLabel } from '../attributes.js'
import { DOCS_TABLE_STORE_KEY } from '../docs/mdast.js'
import { markdownToPlainText } from '../inline/hast.js'
import { defineDirective } from '../types.js'
import { getUsageReports, parseUsageSynopsis, splitUsageFence } from '../usageSynopsis.js'

export const USAGE_FENCE_LANG = 'usage'

const PIECE_CLASS_NAMES: Record<Exclude<UsagePiece['kind'], 'text'>, string> = {
  arg: 'vl-md-usage-arg',
  command: 'vl-md-usage-command',
  group: 'vl-md-usage-group',
  option: 'vl-md-usage-option',
  repeat: 'vl-md-usage-repeat',
  sep: 'vl-md-usage-sep',
  value: 'vl-md-usage-value',
}

function textNode(value: string): ElementContent {
  return { type: 'text', value }
}

function span(className: string, children: ElementContent[]): Element {
  return { type: 'element', children, properties: { className: [className] }, tagName: 'span' }
}

function pieceToHast(piece: UsagePiece): ElementContent {
  if (piece.kind === 'group')
    return span(PIECE_CLASS_NAMES.group, [textNode('['), ...piece.children.map(pieceToHast), textNode(']')])

  return piece.kind === 'text' ? textNode(piece.text) : span(PIECE_CLASS_NAMES[piece.kind], [textNode(piece.text)])
}

/** One `<code>` per synopsis; its text content is exactly the normalised synopsis. */
function synopsisToHast(synopsis: UsageSynopsis): Element {
  return {
    type: 'element',
    children: synopsis.balanced ? synopsis.pieces.map(pieceToHast) : [textNode(synopsis.text)],
    properties: {},
    tagName: 'code',
  }
}

/**
 * The `usage` leaf node both forms produce. The spans are built here (span
 * classes pass the sanitizer); `applyHast` adds the wrapper's classes after
 * sanitizing and `finalizeHast` links options to reference rows.
 */
export function makeUsageNode(synopses: readonly UsageSynopsis[], position?: Position): LeafDirective {
  return {
    name: 'usage',
    type: 'leafDirective',
    attributes: {},
    // The render result's `text` reads the synopses from here.
    children: synopses.length ? [{ type: 'text', value: synopses.map((synopsis) => synopsis.text).join('\n') }] : [],
    data: {
      hChildren: synopses.map(synopsisToHast),
      hName: 'div',
      hProperties: {},
    },
    ...(position ? { position } : {}),
  }
}

type ParsedUsageLine = { attributes: Record<string, boolean | string>; synopses: UsageSynopsis[]; warnings: string[] }

/** Reads a `::usage[synopsis]{…}` line: the label is taken as written (`<name>` is not HTML). */
export function parseUsageLine(line: string): ParsedUsageLine | undefined {
  const trimmed = line.trim()
  if (!trimmed.startsWith('::usage')) return undefined

  const rest = trimmed.slice('::usage'.length)
  if (rest && !/^[\s[{]/.test(rest)) return undefined

  const label = readDirectiveLabel(rest.trimStart())
  if (!label) return undefined

  const rawAttributes = label.rest.trim()
  if (rawAttributes && (!rawAttributes.startsWith('{') || !rawAttributes.endsWith('}'))) return undefined

  const attributes = parseDirectiveAttributesDetailed(rawAttributes)
  const source = label.rawLabel?.trim() ?? ''

  return {
    attributes: attributes.attributes,
    synopses: source ? [parseUsageSynopsis(source, true)] : [],
    warnings: attributes.warnings,
  }
}

function getLineReports(parsed: ParsedUsageLine): Array<string | UsageReport> {
  return [
    ...parsed.warnings,
    ...getUnknownAttributeWarnings('usage', [], parsed.attributes),
    ...getUsageReports(parsed.synopses),
  ]
}

/** Builds the `::usage` leaf (the renderer side of `leaf.build`). */
function buildUsageLine(line: string, sink: DirectiveMessageSink, position?: Position): LeafDirective | undefined {
  const parsed = parseUsageLine(line)
  if (!parsed) return undefined

  for (const report of getLineReports(parsed))
    if (typeof report === 'string') sink.message(report)
    else sink.message(report.message, { code: report.code })

  return makeUsageNode(parsed.synopses, position)
}

function lintUsageLine(line: string): Array<DirectiveLintReport | string> {
  const parsed = parseUsageLine(line)
  if (!parsed) return []

  return getLineReports(parsed).map((report) => (typeof report === 'string' ? report : { code: report.code, message: report.message }))
}

/** The ```` ```usage ```` fence as a `usage` leaf, with its diagnostics. */
export function convertUsageFence(node: Code): { directive: LeafDirective; reports: UsageReport[] } {
  const synopses = splitUsageFence(node.value).map((source) => parseUsageSynopsis(source))

  return { directive: makeUsageNode(synopses, node.position), reports: getUsageReports(synopses) }
}

/** Diagnostics of a ```` ```usage ```` fence's content (the linter's side of `convertUsageFence`). */
export function lintUsageFence(value: string): UsageReport[] {
  return getUsageReports(splitUsageFence(value).map((source) => parseUsageSynopsis(source)))
}

/** Name tokens an entry answers to: its name split at commas and whitespace, plus its `aliases` field. */
function getEntryFlags(entry: DocEntry): string[] {
  const aliases = entry.values.aliases ?? entry.fields.aliases ?? ''

  return `${entry.name} ${aliases}`
    .split(/[\s,]+/)
    .map((token) => token.replace(/`/g, '').replace(/=.*$/, ''))
    .filter(Boolean)
}

/** Source extent of a reference table: its marker line and the lines of its rows. */
export type UsageTableExtent = { rows: ReadonlySet<number>; start?: number }

/** Extents of the page's docs-tables, from the models their mdast stage stored. */
function readTableExtents(store: DirectiveRenderStore): UsageTableExtent[] {
  const models = (store.get(DOCS_TABLE_STORE_KEY) as DocsTableModel[] | undefined) ?? []

  return models.map((model) => ({
    rows: new Set(model.entries.flatMap((entry) => (entry.place ? [entry.place.line] : []))),
    ...(model.place ? { start: model.place.line } : {}),
  }))
}

/**
 * The row an option links to: among the reference-table rows that answer to
 * `flag`, the one of the table nearest to `line`. A table spans from its
 * marker to its last row (a table holding the line is at distance 0); ties go
 * to the table that follows. Standalone entries are not tables and never
 * match.
 */
export function findUsageEntry(
  flag: string,
  entries: readonly DocEntry[],
  line: number | undefined,
  extents: readonly UsageTableExtent[] = [],
): DocEntry | undefined {
  const tables = new Map<DocEntryTable, { first?: DocEntry; max: number; min: number }>()

  for (const entry of entries) {
    if (!entry.table) continue

    const table = tables.get(entry.table) ?? { max: Number.NEGATIVE_INFINITY, min: Number.POSITIVE_INFINITY }

    if (typeof entry.line === 'number') {
      const extent = extents.find((candidate) => candidate.rows.has(entry.line!))

      table.min = Math.min(table.min, extent?.start ?? entry.line, entry.line)
      table.max = Math.max(table.max, entry.line)
    }

    if (!table.first && getEntryFlags(entry).includes(flag)) table.first = entry
    tables.set(entry.table, table)
  }

  let best: { distance: number; entry: DocEntry; follows: boolean } | undefined

  for (const { first, max, min } of tables.values()) {
    if (!first) continue

    const at = line ?? 0
    const follows = min > at
    const distance = !Number.isFinite(min) ? Number.MAX_SAFE_INTEGER : follows ? min - at : at > max ? at - max : 0

    if (!best || distance < best.distance || (distance === best.distance && follows && !best.follows))
      best = { distance, entry: first, follows }
  }

  return best?.entry
}

function hasClass(node: Element, className: string): boolean {
  const value = node.properties.className

  return Array.isArray(value) ? value.includes(className) : value === className
}

function plainText(node: ElementContent): string {
  if (node.type === 'text') return node.value

  return node.type === 'element' ? node.children.map(plainText).join('') : ''
}

function collectOptions(node: Element, options: Element[] = []): Element[] {
  for (const child of node.children)
    if (child.type === 'element') {
      if (hasClass(child, PIECE_CLASS_NAMES.option)) options.push(child)
      else collectOptions(child, options)
    }

  return options
}

export const usageDirective = defineDirective({
  name: 'usage',
  allowedAttributes: [],
  applyHast(node, _config, { mergeClassNames }) {
    node.properties.className = mergeClassNames('vl-md-usage', 'not-prose')
    node.properties.dataDirective = 'usage'
  },
  description:
    'CLI synopsis that wraps at group boundaries with a hanging indent; options link to their reference-table rows. A ```usage fence is the multi-line form.',
  editor: {
    detail: 'CLI synopsis leaf directive',
    label: '::usage',
    snippet: '::usage[${orbit remote add} <${name}> [--${mode} <${mode}>]]\n${}',
    snippets: [
      {
        detail: 'CLI synopses over several lines (blank lines separate synopses)',
        label: '```usage',
        snippet: '```usage\n${orbit remote add} <${name}> <${url}>\n  [--${mode} mirror|two-way]\n```\n${}',
      },
    ],
  },
  finalizeHast(node, _config, { entries, store }) {
    if (entries.length === 0) return

    const line = node.position?.start.line
    const extents = readTableExtents(store)

    for (const option of collectOptions(node)) {
      const flag = plainText(option)
      const entry = findUsageEntry(flag, entries, line, extents)
      if (!entry) continue

      // Plain text of the summary as inline roles read it (`:kbd[Ctrl+C]` is "Ctrl+C").
      const summary = entry.summary ? markdownToPlainText(entry.summary) : ''

      option.children = [
        {
          type: 'element',
          children: option.children,
          properties: { className: ['vl-md-usage-link'], href: `#${entry.id}`, ...(summary ? { title: summary } : {}) },
          tagName: 'a',
        },
      ]
    }
  },
  kind: 'usage',
  leaf: {
    build: (line, sink, _config, position) => buildUsageLine(line, sink, position),
    lint: (line) => lintUsageLine(line),
    marker: true,
  },
  public: true,
  supportsAttributes: false,
  tagName: 'div',
})
