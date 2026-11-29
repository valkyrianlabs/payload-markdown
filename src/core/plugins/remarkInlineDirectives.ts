import type { Root } from 'mdast'
import type { Plugin } from 'unified'

import { INLINE_STORE_KEY } from '../../directives/inline/hast.js'
import { transformInlineDirectives } from '../../directives/inline/scan.js'
import { reportDiagnostic } from '../diagnostics.js'
import { getDirectiveRenderStore } from '../renderData.js'

/**
 * Inline directives (`:name[label]{…}`): runs after the block markers are
 * lifted and the layouts compiled, so marker lines are never scanned, and
 * before the layout directives read their content, so a reference table
 * sees a role in a cell as its label. The records go to the render store
 * for the hast stage (rehypeApplyLayoutClasses).
 */
export const remarkInlineDirectives: Plugin<[], Root> = () => {
  return (tree, file) => {
    const result = transformInlineDirectives(tree, String(file.value ?? ''))

    getDirectiveRenderStore(file).set(INLINE_STORE_KEY, result.records)

    for (const { code, message, place, severity } of result.reports)
      reportDiagnostic(file, message, { code, place, ...(severity ? { severity } : {}), source: 'directive' })
  }
}
