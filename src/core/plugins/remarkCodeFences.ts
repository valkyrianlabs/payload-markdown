import type { Code, Root } from 'mdast'
import type { Plugin } from 'unified'

import { visit } from 'unist-util-visit'

import type { MarkdownRenderConfig } from '../../types/core.js'

import { convertUsageFence, USAGE_FENCE_LANG } from '../../directives/definitions/usage.js'
import { CODE_META_PROPERTY } from '../codeMeta.js'
import { type DiagnosticFile, reportDiagnostic } from '../diagnostics.js'

/**
 * Code fences at the mdast stage:
 *
 * - a fence with language `usage` becomes a `::usage` leaf (the multi-line
 *   form of the synopsis directive), anywhere in the tree;
 * - any other fence's meta string goes onto its `<code>` element
 *   (`CODE_META_PROPERTY`), where the highlighter reads it. rehype-raw drops
 *   hast `data`, so it travels as a property; the highlighter parses and
 *   reports it, once per block, in document order with the other code
 *   diagnostics.
 */
export const remarkCodeFences: Plugin<[MarkdownRenderConfig?], Root> = () => {
  return (tree, file) => {
    visit(tree, 'code', (node: Code, index, parent) => {
      if (node.lang === USAGE_FENCE_LANG && parent && typeof index === 'number') {
        const { directive, reports } = convertUsageFence(node)
        const start = node.position?.start

        for (const report of reports)
          reportDiagnostic(file as DiagnosticFile, report.message, {
            code: report.code,
            ...(start ? { place: { column: start.column, line: start.line } } : {}),
            source: 'directive',
          })

        parent.children.splice(index, 1, directive as never)
        return
      }

      if (!node.meta) return

      const data = (node.data ??= {}) as { hProperties?: Record<string, unknown> }

      data.hProperties = { ...(data.hProperties ?? {}), [CODE_META_PROPERTY]: node.meta }
    })
  }
}
