import type { DiagnosticPlace } from '../../core/diagnostics.js'
import type { MarkdownDocsConfig } from '../../types/core.js'
import type { ResolvedDocsKind } from './kinds.js'

import {
  isValidFrom,
  parseBindingBoolean,
  parseKeepItem,
  resolveFactReference,
  splitBindingList,
  stripPositionals,
} from './binding.js'
import {
  DOCS_LAYOUTS,
  DOCS_OTHER_FIELDS_KEY,
  findDocsKindForEntry,
  GENERIC_DOCS_KIND,
  getDocsKindField,
  getDocsKindNames,
  getDocsRowKind,
  mapHeaderToField,
  normalizeHeader,
  resolveDocsKind,
} from './kinds.js'
import { attributeToComparable, collapseWhitespace } from './text.js'

/**
 * The reference-entry model shared by the renderer and the editor linter.
 * Both describe a `docs-table` with the same plain input (its attributes, its
 * pipe tables as cell text and source, and its `:::entry` blocks) and get the
 * same rows, ids-to-be, bindings and diagnostics back. Positions are 1-based
 * source places.
 */

export const DOCS_DIAGNOSTIC_CODES = [
  'docs-table-no-table',
  'docs-table-multiple-tables',
  'duplicate-entry',
  'entry-field-conflict',
  'unknown-kind',
  'unknown-column',
  'invalid-binding',
  'entry-outside-table-with-children',
] as const

export type DocsDiagnosticCode = (typeof DOCS_DIAGNOSTIC_CODES)[number]

export type DocsReport = {
  code: DocsDiagnosticCode
  message: string
  place?: DiagnosticPlace
}

/** One table cell: its Markdown source and its comparable text. */
export type DocsSourceCell = { raw: string; text: string }

export type DocsSourceRow = { cells: DocsSourceCell[]; place?: DiagnosticPlace }

export type DocsSourceTable = { header: DocsSourceCell[]; place?: DiagnosticPlace; rows: DocsSourceRow[] }

export type DocsSourceEntry = {
  /** Attributes as strings (a bare attribute is `"true"`). */
  attributes: Record<string, string>
  children: DocsSourceEntry[]
  /** Caller's handle (the renderer's node). */
  handle?: unknown
  /** The `[Name]` as plain text. */
  name: string
  place?: DiagnosticPlace
  /** The first paragraph's Markdown source, when the body starts with one (renderer only). */
  summary?: string
}

export type DocsTableSource = {
  attributes: Record<string, string>
  caption?: string
  entries: DocsSourceEntry[]
  form: 'container' | 'leaf'
  place?: DiagnosticPlace
  tables: DocsSourceTable[]
}

export type DocsField = {
  /** Rendered column index of the cell (cells only). */
  column?: number
  entry?: DocsSourceEntry
  /** An attribute value taken as literal text, not Markdown. */
  literal?: boolean
  origin: 'attribute' | 'body' | 'cell'
  raw: string
  text: string
}

export type DocsModelEntry = {
  children: number[]
  depth: number
  /** The `:::entry` block of the row (its own, or joined to a table row). */
  entry?: DocsSourceEntry
  /** Explicit binding, resolved (absent when invalid). */
  fact?: string
  /** Explicit binding as written (the fact cell, else the entry's `fact`). */
  factRaw?: string
  fields: Map<string, DocsField>
  idOverride?: string
  index: number
  key: string
  kind: string
  name: string
  open: boolean
  parent: number
  path: string[]
  place?: DiagnosticPlace
  /** Index of the table row (in the first table). */
  row?: number
  /** Name relative to the tree parent (what the tree layout shows). */
  segment: string
  summary?: DocsField
  synthetic: boolean
}

export type DocsColumn = {
  /** Rendered header cell index when the column comes from the table. */
  header?: number
  key: string
  label: string
}

export type DocsLayout = (typeof DOCS_LAYOUTS)[number]

export type DocsTableModel = {
  caption?: string
  columns: DocsColumn[]
  complete: boolean
  dense: boolean
  diagnostics: DocsReport[]
  entries: DocsModelEntry[]
  expand: 'all' | number
  /** Original column index of the `fact` column. */
  factColumns: number[]
  filter?: string
  form: 'container' | 'leaf'
  from?: string
  /** Field key of each original column (`name`, `fact`, `summary`, …). */
  headerFields: string[]
  /** Header text of each original column. */
  headerTexts: string[]
  id?: string
  keep: Array<{ field: string; row: string }>
  kind: ResolvedDocsKind
  layout: DocsLayout
  omit: string[]
  palette?: string
  place?: DiagnosticPlace
  /** Slug the row ids start with (from the `#id`, else the caption). */
  prefix: string
  roots: number[]
  stack: 'auto' | 'never'
  striped: boolean
  theme?: string
  tree?: string
}

/** `entry` attributes that are not fields. */
export const ENTRY_RESERVED_ATTRIBUTES = ['class', 'fact', 'id', 'kind', 'open', 'palette', 'theme'] as const

const RESERVED = new Set<string>(ENTRY_RESERVED_ATTRIBUTES)

function attribute(attributes: Record<string, string>, name: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : undefined
}

function quote(value: string): string {
  return `"${value.length > 60 ? `${value.slice(0, 60)}…` : value}"`
}

/** Splits a name into tree segments (no separator: one segment). */
export function splitEntryName(name: string, separator: string | undefined): string[] {
  if (!separator) return [name]

  const segments = name
    .split(separator)
    .map((segment) => segment.trim())
    .filter(Boolean)

  if (segments.length === 0) return [name]

  // A leading separator stays on the first segment (`/var/lib` → `/var`, `lib`).
  if (name.trimStart().startsWith(separator)) segments[0] = `${separator}${segments[0]}`

  return segments
}

/** Join key of a name: code marks stripped (already plain text) and whitespace collapsed. */
export function normalizeEntryName(name: string): string {
  return collapseWhitespace(name)
}

export function getEntryKey(path: readonly string[], separator: string | undefined): string {
  return path
    .map((segment) => stripPositionals(segment))
    .filter(Boolean)
    .join(separator ?? ' ')
}

/**
 * An authored `#id`, reduced to characters that are safe and unambiguous in
 * an id and a URL fragment (letters, digits, `-`, `_`, `.`, `:`). Empty
 * means no override.
 */
export function sanitizeIdOverride(value: string | undefined): string | undefined {
  const cleaned = value?.trim().replace(/[^\w.:-]/g, '')

  return cleaned ? cleaned : undefined
}

function parseExpand(value: string | undefined): 'all' | number {
  const trimmed = value?.trim().toLowerCase()

  if (!trimmed || trimmed === 'all' || trimmed === 'true') return 'all'
  if (trimmed === 'none') return 0
  if (/^\d+$/.test(trimmed)) return Number(trimmed)

  return 'all'
}

function parseFlag(value: string | undefined): boolean {
  return value !== undefined && parseBindingBoolean(value) === true
}

function resolveTree(value: string | undefined, kind: ResolvedDocsKind): string | undefined {
  if (value === undefined) return kind.tree
  if (value === 'true') return kind.tree ?? '.'
  if (value === '' || value === 'false') return undefined

  return value
}

function resolveKind(
  name: string | undefined,
  docs: MarkdownDocsConfig | undefined,
  directive: string,
  place: DiagnosticPlace | undefined,
  diagnostics: DocsReport[],
): { kind: ResolvedDocsKind; name: string } {
  const requested = name?.trim()

  if (requested) {
    const kind = resolveDocsKind(requested, docs)
    if (kind) return { name: requested, kind }

    diagnostics.push({
      code: 'unknown-kind',
      message: `Unknown kind ${quote(requested)} on "${directive}". Falling back to "${GENERIC_DOCS_KIND}". Known kinds: ${getDocsKindNames(docs).join(', ')}.`,
      place,
    })
  }

  return { name: GENERIC_DOCS_KIND, kind: resolveDocsKind(GENERIC_DOCS_KIND, docs)! }
}

type BindingAttributes = {
  complete: boolean
  from?: string
  keep: Array<{ field: string; row: string }>
  omit: string[]
}

function invalidBinding(message: string, place: DiagnosticPlace | undefined): DocsReport {
  return { code: 'invalid-binding', message: `Invalid binding: ${message}`, place }
}

/** Validates `from`, `keep`, `omit` and `complete` (syntax only). */
export function parseTableBindings(
  attributes: Record<string, string>,
  place: DiagnosticPlace | undefined,
  diagnostics: DocsReport[],
): BindingAttributes {
  const result: BindingAttributes = { complete: false, keep: [], omit: [] }
  const from = attribute(attributes, 'from')

  if (from !== undefined) {
    if (isValidFrom(from.trim())) result.from = from.trim()
    else diagnostics.push(invalidBinding(`from=${quote(from)} must be "<source>:" or "<source>:<prefix>".`, place))
  }

  const keep = attribute(attributes, 'keep')

  if (keep !== undefined)
    for (const item of splitBindingList(keep)) {
      const parsed = parseKeepItem(item)

      if (parsed) result.keep.push(parsed)
      else diagnostics.push(invalidBinding(`keep item ${quote(item)} must be "<row key>:<field>".`, place))
    }

  const omit = attribute(attributes, 'omit')

  if (omit !== undefined) {
    const items = splitBindingList(omit)

    if (items.some((item) => !item)) diagnostics.push(invalidBinding(`omit=${quote(omit)} has an empty item.`, place))
    result.omit = items.filter(Boolean)
    if (from === undefined) diagnostics.push(invalidBinding('omit needs from on the same table.', place))
  }

  const complete = attribute(attributes, 'complete')

  if (complete !== undefined) {
    const parsed = parseBindingBoolean(complete)

    if (parsed === undefined)
      diagnostics.push(invalidBinding(`complete=${quote(complete)} must be true or false.`, place))
    else result.complete = parsed
    if (parsed && from === undefined) diagnostics.push(invalidBinding('complete needs from on the same table.', place))
  }

  return result
}

function makeField(origin: DocsField['origin'], raw: string, text: string, extra: Partial<DocsField> = {}): DocsField {
  return { origin, raw, text, ...extra }
}

/**
 * Field values an `:::entry` contributes (its attributes minus the reserved
 * ones). Values of `code` and `type` fields are literal text (`args="<vault>"`);
 * the others are inline Markdown.
 */
export function getEntryAttributeFields(entry: DocsSourceEntry, kind: ResolvedDocsKind): Map<string, DocsField> {
  const fields = new Map<string, DocsField>()

  for (const [key, value] of Object.entries(entry.attributes)) {
    if (RESERVED.has(key) || key === 'summary') continue

    const literal = ['code', 'type'].includes(getDocsKindField(kind, key).render)

    fields.set(
      key,
      makeField('attribute', value, literal ? collapseWhitespace(value) : attributeToComparable(value), {
        entry,
        ...(literal ? { literal: true } : {}),
      }),
    )
  }

  return fields
}

function headerFieldKeys(kind: ResolvedDocsKind, header: DocsSourceCell[]): string[] {
  const seen = new Set<string>(['name'])

  return header.map((cell, index) => {
    if (index === 0) return 'name'
    if (normalizeHeader(cell.text) === 'fact') return 'fact'

    const base = mapHeaderToField(kind, cell.text, index)
    let key = base

    for (let suffix = 2; seen.has(key); ++suffix) key = `${base}-${suffix}`
    seen.add(key)

    return key
  })
}

type Builder = {
  byPath: Map<string, number>
  entries: DocsModelEntry[]
  /** Children of the virtual root. */
  roots: number[]
}

const PATH_SEPARATOR = '\u0000'

function createNode(builder: Builder, path: string[], parent: number, init: Partial<DocsModelEntry>): DocsModelEntry {
  const node: DocsModelEntry = {
    name: path[path.length - 1] ?? '',
    children: [],
    depth: 0,
    fields: new Map(),
    index: builder.entries.length,
    key: '',
    kind: '',
    open: false,
    parent,
    path,
    segment: path[path.length - 1] ?? '',
    synthetic: false,
    ...init,
  }

  builder.entries.push(node)
  if (parent < 0) builder.roots.push(node.index)
  else builder.entries[parent].children.push(node.index)

  return node
}

/** Parent node for `path`, creating synthetic parents as needed. */
function ensureParent(builder: Builder, path: string[]): number {
  let parent = -1

  for (let length = 1; length < path.length; ++length) {
    const prefix = path.slice(0, length)
    const key = prefix.join(PATH_SEPARATOR)
    const existing = builder.byPath.get(key)

    if (existing !== undefined) {
      parent = existing
      continue
    }

    const node = createNode(builder, prefix, parent, { synthetic: true })
    builder.byPath.set(key, node.index)
    parent = node.index
  }

  return parent
}

function applyEntryFields(
  node: DocsModelEntry,
  entry: DocsSourceEntry,
  kind: ResolvedDocsKind,
  directive: string,
  diagnostics: DocsReport[],
) {
  for (const [key, field] of getEntryAttributeFields(entry, kind)) {
    const current = node.fields.get(key)

    if (current?.origin === 'cell' && current.text !== '') {
      if (current.text !== field.text)
        diagnostics.push({
          code: 'entry-field-conflict',
          message: `Entry ${quote(entry.name)} sets "${key}" to ${quote(field.text)}, but its row in "${directive}" says ${quote(current.text)}. The table cell is rendered.`,
          place: entry.place,
        })
      continue
    }

    node.fields.set(key, field)
  }
}

function getSummaryFromBody(entry: DocsSourceEntry): DocsField | undefined {
  return entry.summary === undefined ? undefined : makeField('body', entry.summary, '', { entry })
}

/** Builds the model of one `docs-table`. */
export function buildDocsTableModel(source: DocsTableSource, docs?: MarkdownDocsConfig): DocsTableModel {
  const diagnostics: DocsReport[] = []
  const { attributes, place } = source
  const directive = 'docs-table'
  const { kind } = resolveKind(attribute(attributes, 'kind'), docs, directive, place, diagnostics)
  const layoutValue = attribute(attributes, 'layout')
  const layout = (DOCS_LAYOUTS as readonly string[]).includes(layoutValue ?? '') ? (layoutValue as DocsLayout) : kind.layout
  const tree = resolveTree(attribute(attributes, 'tree'), kind)
  const bindings = parseTableBindings(attributes, place, diagnostics)
  const caption = source.caption?.trim() || undefined
  const id = sanitizeIdOverride(attribute(attributes, 'id'))
  const filter = attribute(attributes, 'filter')
  const builder: Builder = { byPath: new Map(), entries: [], roots: [] }
  const [table, ...extraTables] = source.tables

  if (extraTables.length > 0)
    diagnostics.push({
      code: 'docs-table-multiple-tables',
      message: `Directive "${directive}" holds ${source.tables.length} pipe tables; rows come from the first, the others render as plain tables.`,
      place: extraTables[0].place ?? place,
    })

  if (!table && source.entries.length === 0)
    diagnostics.push({
      code: 'docs-table-no-table',
      message: `Directive "${directive}" has no pipe table and no "entry" blocks.`,
      place,
    })

  const headerFields = table ? headerFieldKeys(kind, table.header) : []
  const factColumns = headerFields.flatMap((key, index) => (key === 'fact' ? [index] : []))
  const renderedColumn = headerFields.map((_, index) => index - factColumns.filter((fact) => fact < index).length)
  const factOf = new Map<number, DocsSourceCell>()

  // Table rows.
  table?.rows.forEach((row, rowIndex) => {
    const cells = table.header.map((_, index) => row.cells[index] ?? { raw: '', text: '' })
    const name = normalizeEntryName(cells[0]?.text ?? '')

    if (!name && cells.every((cell) => !cell.text)) return

    const path = splitEntryName(name, tree)
    const key = path.join(PATH_SEPARATOR)
    const existing = builder.byPath.get(key)
    const reuse = existing !== undefined && builder.entries[existing].synthetic ? builder.entries[existing] : undefined

    if (existing !== undefined && !reuse)
      diagnostics.push({
        code: 'duplicate-entry',
        message: `Duplicate entry ${quote(name)} in "${directive}". Joins and links use the first one.`,
        place: row.place,
      })

    const node = reuse ?? createNode(builder, path, ensureParent(builder, path), {})

    if (existing === undefined) builder.byPath.set(key, node.index)

    node.synthetic = false
    node.name = name
    node.place = row.place
    node.row = rowIndex

    cells.forEach((cell, index) => {
      const field = headerFields[index]
      if (index === 0 || !field) return

      if (field === 'fact') {
        if (!factOf.has(node.index) && cell.text) factOf.set(node.index, cell)
        return
      }

      const value = makeField('cell', cell.raw, cell.text, { column: renderedColumn[index] })

      if (field === 'summary') node.summary = value
      else node.fields.set(field, value)
    })
  })

  // Entry blocks, joined to rows by path.
  const addEntry = (entry: DocsSourceEntry, parentPath: string[]) => {
    const name = normalizeEntryName(entry.name)
    const path = [...parentPath, ...splitEntryName(name, tree)]
    const key = path.join(PATH_SEPARATOR)
    const existing = builder.byPath.get(key)
    const existingNode = existing === undefined ? undefined : builder.entries[existing]
    let node: DocsModelEntry

    if (existingNode && !existingNode.entry) {
      // A table row or a synthetic parent: the entry joins it.
      node = existingNode
      node.entry = entry

      if (node.synthetic) {
        node.synthetic = false
        node.name = name
        node.place = entry.place
      }

      applyEntryFields(node, entry, kind, directive, diagnostics)
      if (!node.summary || node.summary.text === '' && node.summary.raw === '') {
        const bodySummary = getSummaryFromBody(entry)
        if (bodySummary) node.summary = { ...bodySummary, column: node.summary?.column }
      }
    } else {
      if (existingNode)
        diagnostics.push({
          code: 'duplicate-entry',
          message: `Duplicate entry ${quote(name)} in "${directive}". Joins and links use the first one.`,
          place: entry.place,
        })

      node = createNode(builder, path, ensureParent(builder, path), { name, entry, place: entry.place })
      if (!existingNode) builder.byPath.set(key, node.index)
      node.fields = getEntryAttributeFields(entry, kind)
      node.summary = getSummaryFromBody(entry)
    }

    const entryFact = attribute(entry.attributes, 'fact')

    if (entryFact !== undefined) {
      const cell = factOf.get(node.index)

      if (cell && collapseWhitespace(entryFact) !== cell.text)
        diagnostics.push({
          code: 'entry-field-conflict',
          message: `Entry ${quote(entry.name)} sets "fact" to ${quote(entryFact)}, but its row in "${directive}" says ${quote(cell.text)}. The table cell is used.`,
          place: entry.place,
        })
      else if (!cell) factOf.set(node.index, { raw: entryFact, text: collapseWhitespace(entryFact) })
    }

    for (const child of entry.children) addEntry(child, path)
  }

  for (const entry of source.entries) addEntry(entry, [])

  // Order (pre-order), depth, keys, kinds, facts.
  const ordered: DocsModelEntry[] = []
  const visit = (index: number, depth: number, parent: number) => {
    const node = builder.entries[index]
    const parentNode = parent >= 0 ? ordered[parent] : undefined

    node.depth = depth
    node.parent = parent
    node.index = ordered.length
    node.segment = node.path[node.path.length - 1] ?? node.name
    if (node.synthetic) node.name = tree ? node.path.join(tree) : node.segment
    node.key = getEntryKey(node.path, tree)
    node.kind = (node.entry && attribute(node.entry.attributes, 'kind')?.trim()) || getDocsRowKind(kind, node.name)
    node.open = node.entry ? parseFlag(attribute(node.entry.attributes, 'open')) : false
    node.idOverride = node.entry ? sanitizeIdOverride(attribute(node.entry.attributes, 'id')) : undefined

    const fact = factOf.get(index)

    if (fact) {
      const resolved = resolveFactReference(fact.text, bindings.from, tree)

      node.factRaw = fact.raw

      if (resolved.ok) node.fact = resolved.id
      else
        diagnostics.push(
          invalidBinding(`fact ${quote(fact.text)} of ${quote(node.name)} ${resolved.error}.`, node.entry?.place ?? node.place),
        )
    }

    ordered.push(node)

    const own = node.index
    const children = node.children

    node.children = []
    if (parentNode) parentNode.children.push(own)

    for (const child of children) visit(child, depth + 1, own)
  }

  for (const root of builder.roots) visit(root, 0, -1)

  const roots = ordered.filter((node) => node.parent < 0).map((node) => node.index)

  return {
    ...(caption ? { caption } : {}),
    columns: resolveColumns(source, kind, table, headerFields, renderedColumn, ordered, place, diagnostics),
    complete: bindings.complete,
    dense: parseFlag(attribute(attributes, 'dense')),
    diagnostics,
    entries: ordered,
    expand: parseExpand(attribute(attributes, 'expand')),
    factColumns,
    ...(filter !== undefined && parseBindingBoolean(filter) !== false
      ? { filter: parseBindingBoolean(filter) === true ? '' : filter }
      : {}),
    form: source.form,
    ...(bindings.from ? { from: bindings.from } : {}),
    headerFields,
    headerTexts: table ? table.header.map((cell) => cell.text) : [],
    ...(id ? { id } : {}),
    keep: bindings.keep,
    kind,
    layout,
    omit: bindings.omit,
    ...(attribute(attributes, 'palette')?.trim() ? { palette: attribute(attributes, 'palette')!.trim() } : {}),
    ...(place ? { place } : {}),
    prefix: slugPart(id ?? caption ?? ''),
    roots,
    stack: attribute(attributes, 'stack')?.trim() === 'never' ? 'never' : 'auto',
    striped: parseFlag(attribute(attributes, 'striped')),
    ...(attribute(attributes, 'theme')?.trim() ? { theme: attribute(attributes, 'theme')!.trim() } : {}),
    ...(tree ? { tree } : {}),
  }
}

function resolveColumns(
  source: DocsTableSource,
  kind: ResolvedDocsKind,
  table: DocsSourceTable | undefined,
  headerFields: string[],
  renderedColumn: number[],
  entries: DocsModelEntry[],
  place: DiagnosticPlace | undefined,
  diagnostics: DocsReport[],
): DocsColumn[] {
  const fromTable = new Map<string, DocsColumn>()

  headerFields.forEach((key, index) => {
    if (key === 'fact') return
    fromTable.set(key, {
      header: renderedColumn[index],
      key,
      label: table?.header[index]?.text || getDocsKindField(kind, key).label,
    })
  })

  const column = (key: string): DocsColumn => fromTable.get(key) ?? { key, label: getDocsKindField(kind, key).label }
  const requested = attribute(source.attributes, 'columns')

  if (requested !== undefined) {
    const known = new Set<string>(['name', 'summary', ...fromTable.keys()])

    for (const key of Object.keys(kind.fields)) if (key !== DOCS_OTHER_FIELDS_KEY) known.add(key)
    for (const entry of entries) for (const key of entry.fields.keys()) known.add(key)

    const keys: string[] = []

    for (const key of splitBindingList(requested).filter(Boolean)) {
      if (!known.has(key)) {
        diagnostics.push({
          code: 'unknown-column',
          message: `Unknown column ${quote(key)} in columns on "docs-table". Columns are field keys: name, summary, the kind's fields, the table's headers or entry attributes.`,
          place,
        })
        continue
      }

      if (!keys.includes(key)) keys.push(key)
    }

    return ['name', ...keys.filter((key) => key !== 'name')].map(column)
  }

  if (table) return headerFields.filter((key) => key !== 'fact').map(column)

  const defaults = kind.columns ?? ['name', 'summary']
  const used = (key: string) =>
    key === 'name' || key === 'summary' || entries.some((entry) => entry.fields.has(key))

  return ['name', ...defaults.filter((key) => key !== 'name' && used(key))].map(column)
}

/** Slug used in row ids (lowercase ASCII, runs of other characters become `-`). */
export function slugPart(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/['"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Id base of a row: `<prefix>-<slug(path)>`, `entry` when the path has no ASCII letters or digits. */
export function getEntryIdBase(prefix: string, path: readonly string[]): string {
  const own = slugPart(path.join(' ')) || 'entry'

  return prefix ? `${prefix}-${own}` : own
}

export type StandaloneEntryModel = {
  diagnostics: DocsReport[]
  entry: DocsSourceEntry
  fact?: string
  fields: Map<string, DocsField>
  idOverride?: string
  key: string
  kind: ResolvedDocsKind
  name: string
  rowKind: string
  summary?: DocsField
}

/** Model of an `:::entry` outside a `docs-table` (a reference block of its own). */
export function buildStandaloneEntryModel(
  entry: DocsSourceEntry,
  childCount: number,
  docs?: MarkdownDocsConfig,
): StandaloneEntryModel {
  const diagnostics: DocsReport[] = []
  const name = normalizeEntryName(entry.name)
  const kindValue = attribute(entry.attributes, 'kind')?.trim()
  const kind = (kindValue && findDocsKindForEntry(kindValue, docs)) || resolveDocsKind(GENERIC_DOCS_KIND, docs)!
  const factValue = attribute(entry.attributes, 'fact')
  let fact: string | undefined

  if (childCount > 0)
    diagnostics.push({
      code: 'entry-outside-table-with-children',
      message: `Entry ${quote(name)} has child entries but is not inside a "docs-table"; they render as separate reference blocks. Wrap them in :::docs-table for a tree.`,
      place: entry.place,
    })

  if (factValue !== undefined) {
    const resolved = resolveFactReference(collapseWhitespace(factValue), undefined, undefined)

    if (resolved.ok) fact = resolved.id
    else
      diagnostics.push(
        invalidBinding(
          `fact ${quote(factValue)} of ${quote(name)} must be a full "<source>:<id>" outside a docs-table with from.`,
          entry.place,
        ),
      )
  }

  return {
    diagnostics,
    entry,
    ...(fact ? { fact } : {}),
    fields: getEntryAttributeFields(entry, kind),
    ...(sanitizeIdOverride(attribute(entry.attributes, 'id')) ? { idOverride: sanitizeIdOverride(attribute(entry.attributes, 'id')) } : {}),
    name,
    key: getEntryKey([name], undefined),
    kind,
    rowKind: kindValue || kind.entry,
    ...(entry.summary !== undefined ? { summary: makeField('body', entry.summary, '', { entry }) } : {}),
  }
}
