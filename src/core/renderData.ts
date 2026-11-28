import type { HeadingAnchor } from '../directives/headingAnchors.js'
import type { DiagnosticPlace } from './diagnostics.js'

export type MarkdownLinkKind = 'definition' | 'directive' | 'image' | 'link'

/** An authored URL: a link, image, link definition, or a directive `href`/`src`. */
export type MarkdownLink = {
  kind: MarkdownLinkKind
  url: string
}

/** The `docs-table` a reference entry is a row of. */
export type DocEntryTable = {
  /** The `[Caption]`, as plain text. */
  caption?: string
  /** `from` (the binding prefix), as authored. */
  from?: string
  /** The table's `#id`, when it has one (the wrapper's `id`). */
  id?: string
  /** The table's kind (`options`, `fields`, …; `generic` by default). */
  kind: string
}

/**
 * One documented thing (a command, an option, a config key, …): a row of a
 * `docs-table` or a standalone `:::entry`. Values are strings as authored.
 */
export type DocEntry = {
  /** Depth in the table's tree (top-level rows are 0). */
  depth: number
  /** Explicit fact binding (a `fact` column or `fact` attribute), resolved against the table's `from`. */
  fact?: string
  /**
   * Fields as authored: table cells (their Markdown source) and `:::entry`
   * attributes. A field that is present but blank is `""`; a field the
   * entry does not have is absent.
   */
  fields: Record<string, string>
  /** The exact `id` of the row in the HTML (and the `#fragment` that links to it). */
  id: string
  /**
   * Row key for implicit binding (`from` + key): the path with positionals
   * (`<…>`) removed, joined with the tree separator (or a space).
   */
  key: string
  /** Kind of the entry (`option`, `field`, …). */
  kind: string
  /** 1-based source line of the row or `:::entry` marker (absent for synthesised parents). */
  line?: number
  /** The name (first column or `[Name]`), as plain text. */
  name: string
  /** `id` of the parent entry (tree rows and nested entries). */
  parent?: string
  /** Names from the root of the table's tree to this entry. */
  path: string[]
  /** Summary as authored (the summary cell, or the entry's first paragraph). Blank is `""`. */
  summary?: string
  /** A parent `tree` created because a row's name implied it. */
  synthetic?: true
  /** Present for rows of a `docs-table`; absent for a standalone `:::entry`. */
  table?: DocEntryTable
  /**
   * Comparable values of `fields`: plain text with code marks and escapes
   * removed and whitespace collapsed (the values `pmdocs facts check` compares).
   */
  values: Record<string, string>
}

type EntryGroup = { entries: DocEntry[]; order?: DiagnosticPlace; sequence: number }

/** Structured data the pipeline stages record on the VFile. */
export type RenderData = {
  /** Groups of entries recorded by `applyHast`; read through `getRenderEntries`. */
  entryGroups?: EntryGroup[]
  headings?: HeadingAnchor[]
  links?: MarkdownLink[]
  text?: string
}

const RENDER_DATA_KEY = 'payloadMarkdown'
const DIRECTIVE_STORE_KEY = 'payloadMarkdownDirectiveStore'

type FileWithData = { data: Record<string, unknown> }

export function setRenderData(file: unknown, data: RenderData) {
  const target = (file as FileWithData).data
  target[RENDER_DATA_KEY] = { ...(target[RENDER_DATA_KEY] as RenderData | undefined), ...data }
}

export function getRenderData(file: unknown): RenderData {
  return ((file as FileWithData).data?.[RENDER_DATA_KEY] as RenderData | undefined) ?? {}
}

/** Per-render directive store (see `DirectiveRenderStore`). */
export function getDirectiveRenderStore(file: unknown): Map<string, unknown> {
  const target = (file as FileWithData).data
  let store = target[DIRECTIVE_STORE_KEY] as Map<string, unknown> | undefined

  if (!store) {
    store = new Map()
    target[DIRECTIVE_STORE_KEY] = store
  }

  return store
}

export function recordRenderEntries(file: unknown, entries: DocEntry[], order: DiagnosticPlace | undefined) {
  const data = getRenderData(file)
  const groups = data.entryGroups ?? []

  groups.push({ entries, order, sequence: groups.length })
  setRenderData(file, { entryGroups: groups })
}

/** Recorded entries in document order: groups by source position, entries in group order. */
export function getRenderEntries(file: unknown): DocEntry[] {
  const groups = [...(getRenderData(file).entryGroups ?? [])]

  groups.sort(
    (left, right) =>
      (left.order?.line ?? Number.MAX_SAFE_INTEGER) - (right.order?.line ?? Number.MAX_SAFE_INTEGER) ||
      (left.order?.column ?? 0) - (right.order?.column ?? 0) ||
      left.sequence - right.sequence,
  )

  return groups.flatMap((group) => group.entries)
}
