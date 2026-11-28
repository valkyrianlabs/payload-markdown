import type { ContainerDirective } from 'mdast-util-directive'

import type { DocsField, DocsSourceEntry, DocsTableModel, DocsTableSource } from '../docs/model.js'
import type { DirectiveLintFrame, DirectiveLintReport, LayoutDirectiveTransformContext } from '../types.js'

import { applyDocsTableHast } from '../docs/hast.js'
import {
  DOCS_TABLE_STORE_KEY,
  getCachedModel,
  getReferenceLabel,
  getStringAttributes,
  isEntryDirective,
  prepareEntryNode,
  prepareTableNode,
  pushStore,
  readEntrySource,
  readStore,
  readTableSource,
  setCachedModel,
} from '../docs/mdast.js'
import { buildDocsTableModel } from '../docs/model.js'
import { referenceLabelToText } from '../docs/text.js'
import { defineDirective } from '../types.js'

export const DOCS_TABLE_LAYOUTS = ['table', 'tree', 'list'] as const
export const DOCS_TABLE_STACKS = ['auto', 'never'] as const
export const DOCS_TABLE_DETAILS = ['closed', 'open'] as const

/** Editor-linter state of an open `docs-table` frame (the `entry` hooks add to it). */
export type DocsTableLintState = { source: DocsTableSource }

/** Editor-linter state of an open `entry` frame. */
export type EntryLintState = { childCount: number; row: boolean; source: DocsSourceEntry }

function toStringAttributes(attributes: Record<string, boolean | string>): Record<string, string> {
  return Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key, String(value)]))
}

export function getLintFramePlace(frame: DirectiveLintFrame) {
  return { column: frame.column ?? 1, line: frame.line }
}

/** Model reports as lint reports (positioned on their own lines). */
export function toLintReports(
  reports: ReadonlyArray<{ code: string; message: string; place?: { column: number; line: number }; severity?: 'info' }>,
): DirectiveLintReport[] {
  return reports.map((report) => ({
    code: report.code,
    message: report.message,
    ...(report.place ? { column: report.place.column, line: report.place.line } : {}),
    ...(report.severity ? { severity: report.severity } : {}),
  }))
}

function readDocsTableSource(node: ContainerDirective, context: LayoutDirectiveTransformContext): DocsTableSource {
  const { source, store } = context

  return {
    attributes: getStringAttributes(node),
    ...(getReferenceLabel(node) ? { caption: getReferenceLabel(node) } : {}),
    entries: node.children.filter(isEntryDirective).map((child) => readEntrySource(child, source, store)),
    form: node.data?.vlLeafForm ? 'leaf' : 'container',
    ...(node.data?.vlPlace ? { place: node.data.vlPlace } : {}),
    tables: node.children.flatMap((child) => (child.type === 'table' ? [readTableSource(child, source)] : [])),
  }
}

function getModel(node: ContainerDirective, context: LayoutDirectiveTransformContext): DocsTableModel {
  const cached = getCachedModel<DocsTableModel>(node)
  if (cached) return cached

  const model = buildDocsTableModel(readDocsTableSource(node, context), context.config.docs)
  setCachedModel(node, model)

  return model
}

const DOCS_TABLE_ATTRIBUTES = [
  'kind',
  'layout',
  'columns',
  'tree',
  'expand',
  'filter',
  'stack',
  'details',
  'dense',
  'striped',
  'theme',
  'palette',
  'id',
  'from',
  'keep',
  'omit',
  'complete',
] as const

export const docsTableDirective = defineDirective({
  name: 'docs-table',
  allowedAttributes: DOCS_TABLE_ATTRIBUTES,
  applyHast(node, config, helpers) {
    const model = readStore<DocsTableModel>(helpers.store, DOCS_TABLE_STORE_KEY, node.properties.dataVlDocsTable)
    if (model) applyDocsTableHast(node, model, config, helpers)
  },
  attributeTypes: {
    complete: { type: 'boolean' },
    dense: { type: 'boolean' },
    kind: { type: 'docsKind' },
    palette: { type: 'palette' },
    striped: { type: 'boolean' },
  },
  attributeValues: {
    details: DOCS_TABLE_DETAILS,
    layout: DOCS_TABLE_LAYOUTS,
    stack: DOCS_TABLE_STACKS,
  },
  container: {},
  description:
    'Reference table: rows from a wrapped pipe table and/or :::entry blocks (joined by name), typed fields, row anchors, and table, tree or list layout. ::docs-table directly above a pipe table is the one-line form.',
  editor: {
    detail: 'Reference table',
    label: 'Docs table',
    snippet:
      ':::docs-table[${Caption}]{kind="${options}"}\n\n| ${Option} | Type | Default | Summary |\n| --- | --- | --- | --- |\n| `--${name}` | `${string}` | | ${What it does.} |\n\n:::\n${}',
    snippets: [
      {
        detail: 'Reference table (one-line form above a pipe table)',
        label: '::docs-table',
        snippet:
          '::docs-table[${Caption}]{kind="${options}"}\n| ${Option} | Type | Default | Summary |\n| --- | --- | --- | --- |\n| `--${name}` | `${string}` | | ${What it does.} |\n${}',
      },
      {
        detail: 'Reference tree from entry blocks',
        label: ':::docs-table (entries)',
        snippet:
          ':::docs-table[${Caption}]{kind="${commands}" layout="tree"}\n\n:::entry[${command}]{args="${<target>}"}\n${Summary.}\n\n:::entry[--${option}]{type="${string}"}\n${What it does.}\n:::\n\n:::\n\n:::\n${}',
      },
    ],
  },
  kind: 'docs-table',
  leaf: {
    missing: {
      code: 'docs-table-no-table',
      message:
        '"::docs-table" must be directly above a pipe table (a blank line between is fine); the line is rendered as text.',
    },
    wraps: 'table',
  },
  lint: {
    block({ frame, node, source }) {
      const state = frame.state as DocsTableLintState | undefined
      if (state && node.type === 'table') state.source.tables.push(readTableSource(node, source))

      return []
    },
    close(frame, { options }) {
      const state = frame.state as DocsTableLintState | undefined
      if (!state) return []

      return toLintReports(buildDocsTableModel(state.source, options.docs).diagnostics)
    },
    open({ attributes, frame, label, rawLabel }) {
      const caption = rawLabel === undefined ? label : referenceLabelToText(rawLabel)
      const state: DocsTableLintState = {
        source: {
          attributes: toStringAttributes(attributes),
          ...(caption ? { caption } : {}),
          entries: [],
          form: 'container',
          place: getLintFramePlace(frame),
          tables: [],
        },
      }

      frame.state = state
      return []
    },
  },
  public: true,
  sanitize: {
    div: ['dataVlDocsEntry', 'dataVlDocsField', 'dataVlDocsFields', 'dataVlDocsTable'],
    p: ['dataVlDocsSummary'],
    table: ['dataVlDocsSource'],
    tr: ['dataVlDocsHead', 'dataVlDocsRow'],
  },
  supportsAttributes: true,
  tagName: 'div',
  themeAttributes: {
    theme: 'docsTable',
  },
  transformMdast(node, context) {
    const model = getModel(node, context)
    const index = pushStore(context.store, DOCS_TABLE_STORE_KEY, model)
    const data = (node.data ??= {}) as { hProperties?: Record<string, unknown> }

    data.hProperties = { ...(data.hProperties ?? {}), dataVlDocsTable: String(index) }

    const table = model.headerFields.length > 0 ? node.children.find((child) => child.type === 'table') : undefined
    if (table?.type === 'table') prepareTableNode(table, model.factColumns)

    for (const entry of model.entries) {
      const handle = entry.entry?.handle as ContainerDirective | undefined
      if (!handle) continue

      handle.data = { ...(handle.data ?? {}), vlDocsRow: true }
      const ownSummary = entry.summary?.entry === entry.entry ? entry.summary : undefined

      prepareEntryNode(
        handle,
        { dataVlDocsEntry: `${index}:${entry.index}` },
        [
          ...[...entry.fields].filter(([, field]) => field.origin === 'attribute' && field.entry === entry.entry),
          ...(ownSummary?.origin === 'attribute' ? [['summary', ownSummary] as [string, DocsField]] : []),
        ],
        ownSummary?.origin === 'body',
      )
    }
  },
  validateAttributes({ attributes }) {
    const warnings: string[] = []
    const { details, expand, layout, stack } = attributes

    if (typeof layout === 'string' && !(DOCS_TABLE_LAYOUTS as readonly string[]).includes(layout))
      warnings.push(`Unsupported docs-table layout "${layout}". Falling back to the kind's layout.`)

    if (typeof stack === 'string' && !(DOCS_TABLE_STACKS as readonly string[]).includes(stack))
      warnings.push(`Unsupported docs-table stack "${stack}". Falling back to "auto".`)

    if (typeof details === 'string' && !(DOCS_TABLE_DETAILS as readonly string[]).includes(details))
      warnings.push(`Unsupported docs-table details "${details}". Use closed or open; falling back to "closed".`)

    if (typeof expand === 'string' && !/^(?:all|none|\d+)$/i.test(expand.trim()))
      warnings.push(`Invalid docs-table expand "${expand}". Use all, none or a depth (0, 1, 2, …); showing every row.`)

    return warnings
  },
  validateMdast(node, context) {
    return getModel(node, context).diagnostics
  },
})
