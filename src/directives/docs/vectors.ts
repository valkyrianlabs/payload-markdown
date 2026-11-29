import type { Root } from 'mdast'

import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

import type { MarkdownRenderConfig } from '../../types/core.js'
import type { InlineDirectiveRecord } from '../inline/scan.js'
import type { DocsTableModel } from './model.js'
import type { DocsTableVectorInput } from './vectorInputs.js'

import { remarkCompileLayouts } from '../../core/plugins/remarkCompileLayouts.js'
import { remarkDirectiveLines } from '../../core/plugins/remarkDirectiveLines.js'
import { remarkInlineDirectives } from '../../core/plugins/remarkInlineDirectives.js'
import { remarkLayoutDirectives } from '../../core/plugins/remarkLayoutDirectives.js'
import { getDirectiveRenderStore } from '../../core/renderData.js'
import { renderMarkdownDocument } from '../../core/renderMarkdown.js'
import { INLINE_STORE_KEY } from '../inline/hast.js'
import { DIRECTIVE_SPEC_VERSION } from '../spec.js'
import { joinFactId } from './binding.js'
import { DOCS_TABLE_STORE_KEY } from './mdast.js'
import { DOCS_TABLE_VECTOR_INPUTS } from './vectorInputs.js'

/**
 * Shared docs-table vectors: for each Markdown input, the tables, rows,
 * bindings, normalised cell values, entries and diagnostics the renderer
 * extracts. Built into `dist/docs-table-vectors.json`; the native
 * `pmdocs facts` tool and the skills' checker are tested against it.
 */

export const DOCS_TABLE_VECTORS_FORMAT = 'payload-markdown.docs-table-vectors/v1'

type VectorCell = { blank: boolean; empty: boolean; raw: string; value: string }

type VectorRow = {
  cells: Record<string, VectorCell>
  depth: number
  /** Explicit binding: the authored value and the resolved id (absent when invalid); `unbound` for the `-` marker. */
  fact?: { id?: string; raw: string; unbound?: true }
  /** The id implicit binding gives (`from` + joiner + key), for a row without an explicit fact in a table with `from`. */
  implicit?: string
  key: string
  line?: number
  name: string
  parent?: number
  path: string[]
  /** `row` (a table row), `entry` (an :::entry block), `row+entry` (joined), or `synthetic` (a tree parent). */
  source: 'entry' | 'row' | 'row+entry' | 'synthetic'
  summary?: { blank: boolean; raw: string }
}

type VectorTable = {
  caption?: string
  columns: string[]
  complete: boolean
  form: 'container' | 'leaf'
  from?: string
  headers: Array<{ field: string; text: string }>
  id?: string
  keep: Array<{ field: string; row: string }>
  kind: string
  layout: string
  line?: number
  omit: string[]
  rows: VectorRow[]
  tree?: string
}

/**
 * A `:fact` of the document (prose, headings, lists, cells, …), in source
 * order. `value` is the label's comparable value (as a cell's), `raw` the
 * directive as written, `field` the bound field (`value` by default). `id`
 * is absent when the binding is invalid.
 */
export type VectorInlineFact = {
  blank: boolean
  column: number
  field: string
  id?: string
  line: number
  raw: string
  value: string
}

export type DocsTableVector = {
  config?: DocsTableVectorInput['config']
  description: string
  diagnostics: Array<{ code?: string; line?: number; message: string }>
  entries: Awaited<ReturnType<typeof renderMarkdownDocument>>['entries']
  /** Present only when the document has a `:fact` (so vectors without one are unchanged). */
  inlineFacts?: VectorInlineFact[]
  markdown: string
  name: string
  tables: VectorTable[]
}

export type DocsTableVectors = {
  format: typeof DOCS_TABLE_VECTORS_FORMAT
  notes: string[]
  specVersion: number
  vectors: DocsTableVector[]
}

/** Runs the directive stages of the pipeline (no HTML) and returns the docs-table models. */
export function extractDocsTableModels(markdown: string, config: MarkdownRenderConfig = {}): DocsTableModel[] {
  return extractDirectiveData(markdown, config).models
}

/** The `:fact` directives of a document, as the vectors describe them. */
export function extractInlineFacts(markdown: string, config: MarkdownRenderConfig = {}): VectorInlineFact[] {
  return extractDirectiveData(markdown, config).inline.flatMap((record) =>
    record.fact
      ? [
          {
            blank: record.fact.blank,
            column: record.place.column,
            field: record.fact.field,
            ...(record.fact.id ? { id: record.fact.id } : {}),
            line: record.place.line,
            raw: record.raw,
            value: record.labelText,
          },
        ]
      : [],
  )
}

function extractDirectiveData(
  markdown: string,
  config: MarkdownRenderConfig,
): { inline: InlineDirectiveRecord[]; models: DocsTableModel[] } {
  let models: DocsTableModel[] = []
  let inline: InlineDirectiveRecord[] = []
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDirectiveLines, config)
    .use(remarkCompileLayouts)
    .use(remarkInlineDirectives)
    .use(remarkLayoutDirectives, config)
    .use(() => (_tree: Root, file: unknown) => {
      const store = getDirectiveRenderStore(file)

      models = (store.get(DOCS_TABLE_STORE_KEY) as DocsTableModel[] | undefined) ?? []
      inline = (store.get(INLINE_STORE_KEY) as InlineDirectiveRecord[] | undefined) ?? []
    })

  processor.runSync(processor.parse(markdown), markdown)

  return { inline, models }
}

function describeTable(model: DocsTableModel, headers: Array<{ field: string; text: string }>): VectorTable {
  const empty = new Set(model.kind.empty)

  return {
    ...(model.caption ? { caption: model.caption } : {}),
    columns: model.columns.map((column) => column.key),
    complete: model.complete,
    form: model.form,
    ...(model.from ? { from: model.from } : {}),
    headers,
    ...(model.id ? { id: model.id } : {}),
    keep: model.keep,
    kind: model.kind.name,
    layout: model.layout,
    ...(model.place ? { line: model.place.line } : {}),
    omit: model.omit,
    rows: model.entries.map((entry) => {
      const cells: Record<string, VectorCell> = {}

      for (const [key, field] of entry.fields)
        cells[key] = { blank: field.text === '', empty: field.text === '' || empty.has(field.text), raw: field.raw, value: field.text }

      const source = entry.synthetic ? 'synthetic' : entry.row !== undefined ? (entry.entry ? 'row+entry' : 'row') : 'entry'

      return {
        cells,
        depth: entry.depth,
        ...(entry.factRaw !== undefined
          ? { fact: { ...(entry.fact ? { id: entry.fact } : {}), raw: entry.factRaw, ...(entry.unbound ? { unbound: true as const } : {}) } }
          : {}),
        ...(model.from && entry.factRaw === undefined && !entry.synthetic
          ? { implicit: joinFactId(model.from, entry.key, model.tree) }
          : {}),
        key: entry.key,
        ...(entry.place ? { line: entry.place.line } : {}),
        name: entry.name,
        ...(entry.parent >= 0 ? { parent: entry.parent } : {}),
        path: entry.path,
        source,
        ...(entry.summary
          ? { summary: { blank: entry.summary.raw.trim() === '', raw: entry.summary.raw } }
          : {}),
      }
    }),
    ...(model.tree ? { tree: model.tree } : {}),
  }
}

/** Header texts of a model's table (first table), with the field each maps to. */
function tableHeaders(model: DocsTableModel): Array<{ field: string; text: string }> {
  return model.headerFields.map((field, index) => ({ field, text: model.headerTexts[index] ?? '' }))
}

export async function buildDocsTableVectors(
  inputs: readonly DocsTableVectorInput[] = DOCS_TABLE_VECTOR_INPUTS,
): Promise<DocsTableVectors> {
  const vectors: DocsTableVector[] = []

  for (const input of inputs) {
    const config: MarkdownRenderConfig = { ...(input.config ?? {}) }
    const rendered = await renderMarkdownDocument(input.markdown, config)
    const models = extractDocsTableModels(input.markdown, config)
    const inlineFacts = extractInlineFacts(input.markdown, config)

    vectors.push({
      ...(input.config ? { config: input.config } : {}),
      name: input.name,
      description: input.description,
      diagnostics: rendered.diagnostics.map((diagnostic) => ({
        ...(diagnostic.code ? { code: diagnostic.code } : {}),
        ...(diagnostic.line !== undefined ? { line: diagnostic.line } : {}),
        message: diagnostic.message,
      })),
      entries: rendered.entries,
      ...(inlineFacts.length > 0 ? { inlineFacts } : {}),
      markdown: input.markdown,
      tables: models.map((model) => describeTable(model, tableHeaders(model))),
    })
  }

  return {
    format: DOCS_TABLE_VECTORS_FORMAT,
    notes: [
      'tables[] are the docs-table blocks in source order; rows[] are in tree order (parent is an index into rows).',
      'cells[field].raw is the field as authored (a cell\'s Markdown source, or an attribute value); value is its comparable value; blank means value is ""; empty also counts the kind\'s empty marks (for explicit null).',
      'A field missing from cells is absent (the row has no such column or attribute), which is not the same as blank.',
      'implicit is the id implicit binding gives a row without an explicit fact in a table with from (never a synthetic row); fact.id is the resolved explicit binding.',
      'entries[] is RenderedMarkdown.entries; diagnostics[] are every renderer diagnostic with its code and line.',
      'inlineFacts[] (present only when the document has one) lists every :fact inline directive in source order, wherever it is (prose, headings, lists, blockquotes, cells): id (absent when the binding is invalid), field (default value), value (the label\'s comparable value, as for a cell), raw (the directive as written), blank, and the line and column of its ":". The recognition rules are inline.recognition in directive-spec.json.',
    ],
    specVersion: DIRECTIVE_SPEC_VERSION,
    vectors,
  }
}
