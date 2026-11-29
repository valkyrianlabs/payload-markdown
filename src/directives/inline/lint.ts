import type { Root } from 'mdast'

import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

import type { DiagnosticPlace } from '../../core/diagnostics.js'
import type { DocsTableModel, StandaloneEntryModel } from '../docs/model.js'
import type { LintMarkdownDirectivesOptions } from '../types.js'
import type { RefEntry } from './refs.js'
import type { InlineDirectiveRecord, InlineReport } from './scan.js'

import { remarkCompileLayouts } from '../../core/plugins/remarkCompileLayouts.js'
import { remarkDirectiveLines } from '../../core/plugins/remarkDirectiveLines.js'
import { remarkInlineDirectives } from '../../core/plugins/remarkInlineDirectives.js'
import { remarkLayoutDirectives } from '../../core/plugins/remarkLayoutDirectives.js'
import { getDirectiveRenderStore } from '../../core/renderData.js'
import { DOCS_TABLE_STORE_KEY, ENTRY_STORE_KEY } from '../docs/mdast.js'
import { getEntryIdBase } from '../docs/model.js'
import { applyHeadingAnchors } from '../headingAnchors.js'
import { getAmbiguousRefMessage, getRefTarget, getUnresolvedRefMessage, matchRef } from './refs.js'
import { mayContainInlineDirective, transformInlineDirectives } from './scan.js'

/**
 * Editor side of inline directives: the renderer's scanner on a copy of the
 * linter's parse, so codes, messages and positions are the renderer's.
 * `:ref` targets are matched against the page's entries and headings, read
 * with the renderer's own mdast stages (the reference-table model). Entry ids
 * are the ids before the renderer makes them unique: a `#id` target that
 * only exists as a collision suffix (`#flags-a-1`) is the one parity gap.
 */

export type InlineLintDiagnostic = {
  code: string
  from: number
  line: number
  message: string
  severity: 'info' | 'warning'
  to: number
}

function toDiagnostic(report: InlineReport): InlineLintDiagnostic {
  return {
    code: report.code,
    from: report.range.from,
    line: report.place.line,
    message: report.message,
    severity: report.severity ?? 'warning',
    to: report.range.to,
  }
}

type PageTargets = { entries: RefEntry[]; headingIds: string[] }

type EntryGroup = { entries: RefEntry[]; order?: DiagnosticPlace; sequence: number }

/** Entries (in the renderer's document order) and heading ids of a document, without rendering HTML. */
function readPageTargets(markdown: string, options: LintMarkdownDirectivesOptions): PageTargets {
  const groups: EntryGroup[] = []
  let headingIds: string[] = []
  const config = { directives: options.directives, docs: options.docs, themes: options.themes }

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDirectiveLines, config)
    .use(remarkCompileLayouts)
    .use(remarkInlineDirectives)
    .use(remarkLayoutDirectives, config)
    .use(() => (tree: Root, file: unknown) => {
      const store = getDirectiveRenderStore(file)
      const tables = (store.get(DOCS_TABLE_STORE_KEY) as DocsTableModel[] | undefined) ?? []
      const standalone = (store.get(ENTRY_STORE_KEY) as StandaloneEntryModel[] | undefined) ?? []

      for (const model of tables)
        groups.push({
          entries: model.entries.map((entry) => ({
            ...(entry.fact ? { fact: entry.fact } : {}),
            id: entry.idOverride ?? getEntryIdBase(model.prefix, entry.path),
            name: entry.name,
            key: entry.key,
            path: entry.path,
            ...(entry.synthetic ? { synthetic: true } : {}),
            table: { ...(model.caption ? { caption: model.caption } : {}) },
          })),
          order: model.place,
          sequence: groups.length,
        })

      for (const model of standalone)
        groups.push({
          entries: [
            {
              ...(model.fact ? { fact: model.fact } : {}),
              id: model.idOverride ?? getEntryIdBase('', [model.name]),
              name: model.name,
              key: model.key,
              path: [model.name],
            },
          ],
          order: model.entry.place,
          sequence: groups.length,
        })

      headingIds = applyHeadingAnchors(tree).map((heading) => heading.id)
    })

  processor.runSync(processor.parse(markdown), markdown)

  // The renderer's order (`getRenderEntries`): groups by source position.
  groups.sort(
    (left, right) =>
      (left.order?.line ?? Number.MAX_SAFE_INTEGER) - (right.order?.line ?? Number.MAX_SAFE_INTEGER) ||
      (left.order?.column ?? 0) - (right.order?.column ?? 0) ||
      left.sequence - right.sequence,
  )

  return { entries: groups.flatMap((group) => group.entries), headingIds }
}

function lintRefs(
  records: readonly InlineDirectiveRecord[],
  markdown: string,
  options: LintMarkdownDirectivesOptions,
): InlineLintDiagnostic[] {
  const refs = records.filter((record) => record.role === 'ref')
  if (refs.length === 0) return []

  const page = readPageTargets(markdown, options)
  const diagnostics: InlineLintDiagnostic[] = []

  for (const record of refs) {
    const target = getRefTarget(record.attributes, record.labelText)
    const match = matchRef(target, page.entries, page.headingIds)
    const at = { from: record.offset, line: record.place.line, to: record.end }

    if (match.kind === 'entry' && match.candidates.length > 1)
      diagnostics.push({ ...at, code: 'ambiguous-ref', message: getAmbiguousRefMessage(target, match.candidates), severity: 'info' })
    else if (match.kind === 'none' && !options.externalRefs)
      diagnostics.push({ ...at, code: 'unresolved-ref', message: getUnresolvedRefMessage(target), severity: 'warning' })
  }

  return diagnostics
}

/**
 * Inline-directive diagnostics for the editor linter. `tree` is the linter's
 * shared parse (it is copied, never changed); `markerLines` are the source
 * lines of block directive markers (they are never prose).
 */
export function lintInlineDirectives(
  markdown: string,
  tree: Root,
  options: LintMarkdownDirectivesOptions,
  markerLines: ReadonlySet<number>,
): InlineLintDiagnostic[] {
  if (!mayContainInlineDirective(markdown)) return []

  const { records, reports } = transformInlineDirectives(structuredClone(tree), markdown, { skipLines: markerLines })

  return [...reports.map(toDiagnostic), ...lintRefs(records, markdown, options)]
}
