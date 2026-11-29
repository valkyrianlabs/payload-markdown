import type { Element, Root } from 'hast'
import type { Plugin } from 'unified'

import { SKIP, visit } from 'unist-util-visit'

/** Classes of the caption above a titled code block (the stylesheet joins it to the block). */
export const CODE_TITLE_CLASS_NAMES = ['md-code-title', 'not-prose']
export const CODE_FIGURE_CLASS_NAMES = ['md-code-figure']

/**
 * Wraps each code block that has a `title` (fence meta) in
 * `<figure data-code-figure><figcaption>Title</figcaption><pre>…</pre></figure>`.
 *
 * Runs after sanitizing: the highlighter leaves the title on the `<pre>` as
 * `data-code-title` (allowlisted on `pre` only, and stripped from raw HTML by
 * rehypeTrustBoundary), so the figure needs no allowlist entry. The title
 * becomes a text node, never parsed as HTML. Untitled blocks are untouched.
 */
export const rehypeCodeFigures: Plugin<[], Root> = () => {
  return (tree) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'pre' || !parent || typeof index !== 'number') return

      const title = node.properties.dataCodeTitle
      if (title === undefined) return

      delete node.properties.dataCodeTitle
      if (typeof title !== 'string' || !title) return

      const figure: Element = {
        type: 'element',
        children: [
          {
            type: 'element',
            children: [{ type: 'text', value: title }],
            properties: { className: [...CODE_TITLE_CLASS_NAMES] },
            tagName: 'figcaption',
          },
          node,
        ],
        properties: { className: [...CODE_FIGURE_CLASS_NAMES], dataCodeFigure: '' },
        tagName: 'figure',
        ...(node.position ? { position: node.position } : {}),
      }

      parent.children.splice(index, 1, figure)

      return [SKIP, index + 1]
    })
  }
}
