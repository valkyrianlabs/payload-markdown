import type { BlockContent, Paragraph, Table, TableRow } from 'mdast'
import type { ContainerDirective } from 'mdast-util-directive'

import type { DiagnosticPlace } from '../../core/diagnostics.js'
import type { SourceIndex } from '../lineScanner.js'
import type { DirectiveRenderStore } from '../types.js'
import type { DocsField, DocsSourceEntry, DocsSourceTable, DocsTableModel, StandaloneEntryModel } from './model.js'

import { getDirectiveLabel } from '../labels.js'
import { createSourceIndex } from '../lineScanner.js'
import {
  getCellSource,
  isPlaceholderHtml,
  nameCellToComparable,
  parseInlineMarkdown,
  phrasingToComparable,
  referenceLabelToText,
} from './text.js'

/**
 * Renderer side of the reference-entry model: reads a compiled `docs-table`
 * or `entry` directive into the model's plain input, then marks the mdast so
 * `applyHast` (after sanitizing) can find each piece: table rows, entry
 * blocks, summary paragraphs, and the entry attributes parsed as Markdown.
 */

export const DOCS_TABLE_STORE_KEY = 'docs-table'
export const ENTRY_STORE_KEY = 'entry'

type ModelData = { vlDocsModel?: DocsTableModel | StandaloneEntryModel }

export function isEntryDirective(node: unknown): node is ContainerDirective {
  return (
    Boolean(node) &&
    typeof node === 'object' &&
    (node as { type?: string }).type === 'containerDirective' &&
    (node as ContainerDirective).name === 'entry'
  )
}

export function getCachedModel<T extends DocsTableModel | StandaloneEntryModel>(node: ContainerDirective): T | undefined {
  return (node.data as ModelData | undefined)?.vlDocsModel as T | undefined
}

export function setCachedModel(node: ContainerDirective, model: DocsTableModel | StandaloneEntryModel) {
  ;((node.data ??= {}) as ModelData).vlDocsModel = model
}

/** Directive attributes as strings (compiled attributes already are). */
export function getStringAttributes(node: ContainerDirective): Record<string, string> {
  const attributes: Record<string, string> = {}

  for (const [key, value] of Object.entries(node.attributes ?? {}))
    attributes[key] = value === null || value === undefined ? '' : String(value)

  return attributes
}

function placeOf(node: { position?: { start: { column: number; line: number } } }): DiagnosticPlace | undefined {
  const start = node.position?.start

  return start ? { column: start.column, line: start.line } : undefined
}

export function readTableSource(table: Table, source: string): DocsSourceTable {
  const [header, ...rows] = table.children
  const cells = (row: TableRow | undefined) =>
    (row?.children ?? []).map((cell, index) => ({
      raw: getCellSource(cell, source),
      text: index === 0 ? nameCellToComparable(cell.children) : phrasingToComparable(cell.children),
    }))

  return {
    header: cells(header),
    place: placeOf(table),
    rows: rows.map((row) => ({ cells: cells(row), place: placeOf(row) })),
  }
}

function firstParagraph(node: ContainerDirective): Paragraph | undefined {
  const first = node.children[0]

  return first?.type === 'paragraph' ? first : undefined
}

const SOURCE_INDEX_STORE_KEY = 'docs-source-index'

/**
 * Line index of the document being rendered: kept in the per-render store
 * (one per render, not per entry, and released with the render), built
 * afresh without one.
 */
function getSourceIndex(source: string, store: DirectiveRenderStore | undefined): SourceIndex {
  const cached = store?.get(SOURCE_INDEX_STORE_KEY) as { index: SourceIndex; source: string } | undefined
  if (cached?.source === source) return cached.index

  const index = createSourceIndex(source)

  store?.set(SOURCE_INDEX_STORE_KEY, { index, source })

  return index
}

/** The paragraph's Markdown source: its position, else the source lines it was split from. */
function sliceSource(node: Paragraph, source: string, store: DirectiveRenderStore | undefined): string {
  const start = node.position?.start.offset
  const end = node.position?.end.offset

  if (typeof start === 'number' && typeof end === 'number') return source.slice(start, end).trim()

  const lines = node.data?.vlSourceLines

  if (lines) {
    const index = getSourceIndex(source, store)
    const from = index.lineStarts[lines.start]
    const to = (index.lineStarts[lines.end] ?? 0) + (index.lines[lines.end]?.length ?? 0)

    if (typeof from === 'number') return source.slice(from, to).trim()
  }

  return phrasingToComparable(node.children)
}

/** The `[label]` of an entry or docs-table as plain text, `<…>` kept (see `referenceLabelToText`). */
export function getReferenceLabel(node: ContainerDirective): string | undefined {
  const raw = node.data?.vlDirectiveRawLabel
  const label = raw === undefined ? getDirectiveLabel(node) : referenceLabelToText(raw)

  return label || undefined
}

/** An `:::entry` and its direct child entries, as model input. */
export function readEntrySource(node: ContainerDirective, source: string, store?: DirectiveRenderStore): DocsSourceEntry {
  const paragraph = firstParagraph(node)

  return {
    name: getReferenceLabel(node) ?? '',
    attributes: getStringAttributes(node),
    children: node.children.filter(isEntryDirective).map((child) => readEntrySource(child, source, store)),
    handle: node,
    place: node.data?.vlPlace,
    ...(paragraph ? { summary: sliceSource(paragraph, source, store) } : {}),
  }
}

export function pushStore<T>(store: DirectiveRenderStore, key: string, value: T): number {
  const list = (store.get(key) as T[] | undefined) ?? []

  list.push(value)
  store.set(key, list)

  return list.length - 1
}

export function readStore<T>(store: DirectiveRenderStore, key: string, index: unknown): T | undefined {
  const position = typeof index === 'string' && /^\d+$/.test(index) ? Number(index) : undefined

  return position === undefined ? undefined : (store.get(key) as T[] | undefined)?.[position]
}

function addProperties(node: { data?: unknown }, properties: Record<string, unknown>) {
  const data = (node.data ??= {}) as { hProperties?: Record<string, unknown> }

  data.hProperties = { ...(data.hProperties ?? {}), ...properties }
}

/** Marks the summary paragraph and appends the entry's attribute fields, parsed as inline Markdown. */
export function prepareEntryNode(
  node: ContainerDirective,
  marker: Record<string, string>,
  fields: ReadonlyArray<[string, DocsField]>,
  summaryFromBody: boolean,
) {
  addProperties(node, marker)

  const paragraph = firstParagraph(node)
  if (paragraph && summaryFromBody) addProperties(paragraph, { dataVlDocsSummary: '' })

  const parts = fields.map(([key, field]) => ({
    type: 'vlDocsField',
    children: field.literal ? [{ type: 'text', value: field.raw }] : parseInlineMarkdown(field.raw),
    data: { hName: 'div', hProperties: { dataVlDocsField: key } },
  }))

  if (parts.length > 0)
    node.children.push({
      type: 'vlDocsFields',
      children: parts,
      data: { hName: 'div', hProperties: { dataVlDocsFields: '' } },
    } as unknown as BlockContent)
}

/**
 * Marks the table a `docs-table` takes its rows from (the table itself, the
 * header row, each body row by index), drops the `fact` column (it is never
 * rendered, nor part of the plain text), and turns placeholder HTML in name
 * cells (`set <remote>`) into text, as the row's name reads it.
 */
export function prepareTableNode(table: Table, factColumns: readonly number[]) {
  addProperties(table, { dataVlDocsSource: '' })

  for (const row of table.children.slice(1)) {
    const cell = row.children[0]
    if (!cell) continue

    cell.children = cell.children.map((child) =>
      isPlaceholderHtml(child) ? { type: 'text', value: (child as { value: string }).value } : child,
    )
  }

  if (factColumns.length > 0) {
    const drop = new Set(factColumns)

    table.align = (table.align ?? []).filter((_, index) => !drop.has(index))
    for (const row of table.children) row.children = row.children.filter((_, index) => !drop.has(index))
  }

  table.children.forEach((row, index) =>
    addProperties(row, index === 0 ? { dataVlDocsHead: '' } : { dataVlDocsRow: String(index - 1) }),
  )
}
