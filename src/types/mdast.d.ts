/**
 * @import {} from 'mdast-util-directive'
 */

import 'mdast-util-directive'

import type { LayoutToken } from './layoutToken'

declare module 'mdast-util-directive' {
  interface ContainerDirectiveData {
    vlCellHeadingDepth?: number
    vlDirectiveLabel?: string
    /** The `[label]` source as written (non-layout directives). */
    vlDirectiveRawLabel?: string
    /** A `docs-table` row (set by the table; the entry then renders as part of it). */
    vlDocsRow?: boolean
    /** Written as the wrapper leaf form (`::docs-table` above a table). */
    vlLeafForm?: boolean
    vlParentHeadingDepth?: number
    /** 1-based source position of the directive's opening marker. */
    vlPlace?: { column: number; line: number }
    /** Position of a `tab` among its parent `tabs` block's tab children. */
    vlTabIndex?: number
  }

  interface LeafDirectiveData {
    hChildren?: unknown[]
    hName?: string
    hProperties?: Record<string, unknown>
  }
}

declare module 'mdast' {
  interface ParagraphData {
    /** Source lines of a paragraph split around directive lines (it has no position). */
    vlSourceLines?: { end: number; start: number }
  }

  interface RootContentMap {
    vlLayoutToken: LayoutToken
  }
}
