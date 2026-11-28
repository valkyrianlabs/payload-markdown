import type { Nodes, Root, RootContent } from 'mdast'

import type { SourceIndex } from './lineScanner.js'
import type { ResolvedDirectivePresets } from './presets.js'

import { getSourceLine, splitParagraphIntoLines } from './lineScanner.js'
import { expandDirectivePresetLine } from './presets.js'
import { layoutDirectiveRegistry } from './registry.js'
import { parseMarkdownSource } from './sourceTree.js'

/**
 * Container markers the Markdown parser swallowed.
 *
 * In CommonMark/GFM a line directly after a table row (no blank line) is
 * another row, and a line directly after a list item or blockquote paragraph
 * is a lazy continuation of that paragraph. So the natural
 *
 *     | `--yes` | Skip the prompt. |
 *     :::
 *
 * never closes anything: the `:::` is a table row. A source line that starts
 * at column 0 with a container marker (`:::`, `:::name…`, `:::endcol`,
 * `:::end`, `:::endsection`, or a preset of one) and that the parser absorbed
 * as a body row of a top-level table, or as a lazy continuation line of a
 * paragraph inside a top-level list or blockquote, is treated as the
 * directive line it was meant to be: the table, list or blockquote ends
 * before it, and the source from that line on is parsed again at the top
 * level (exactly as if a blank line preceded the marker).
 *
 * Markers that are genuinely inside a cell (`| ::: |`), indented list item
 * content, a `>`-prefixed blockquote line, or code are untouched; they still
 * render as text and are reported as nested markers. A line that is not a
 * valid container marker (an unknown name, stray text after the marker) is
 * left where the parser put it too.
 *
 * The renderer, the editor linter and the close labels all run this on the
 * same parse, so they agree on where blocks end.
 */

/** Whether a whole source line is a container marker the layout compiler accepts. */
function isContainerMarkerLine(line: string | undefined, presets: ResolvedDirectivePresets): boolean {
  if (!line?.startsWith(':::')) return false

  const text = expandDirectivePresetLine(line.trim(), presets).text

  return Boolean(layoutDirectiveRegistry.parseMarkdownLineDetailed(text).token)
}

type Context = { index: SourceIndex; presets: ResolvedDirectivePresets }

function findTrappedTableRow(node: Extract<RootContent, { type: 'table' }>, context: Context): number | undefined {
  for (const row of node.children.slice(1)) {
    const start = row.position?.start
    if (!start || start.column !== 1) continue
    if (isContainerMarkerLine(getSourceLine(context.index, start.line), context.presets)) return start.line
  }

  return undefined
}

/** The first lazy continuation line of a nested paragraph that is a marker. */
function findTrappedLazyLine(node: Nodes, context: Context): number | undefined {
  let found: number | undefined

  const visit = (current: Nodes) => {
    if (current.type === 'paragraph') {
      const first = current.position?.start.line

      for (const line of splitParagraphIntoLines(current)) {
        const number = line.startLine
        if (number === undefined || number === first || !line.leadingText?.startsWith(':::')) continue
        if (found !== undefined && number >= found) continue
        if (isContainerMarkerLine(getSourceLine(context.index, number), context.presets)) found = number
      }

      return
    }

    if ('children' in current) for (const child of current.children as Nodes[]) visit(child)
  }

  visit(node)

  return found
}

function findTrappedLine(node: RootContent, context: Context): number | undefined {
  if (node.type === 'table') return findTrappedTableRow(node, context)
  if (node.type === 'list' || node.type === 'blockquote') return findTrappedLazyLine(node, context)

  return undefined
}

/**
 * Stand-ins for the document's definitions, placed before a re-parsed slice
 * so its reference links and footnote calls resolve as they did in the whole
 * document (micromark only links `[x]` when `x` is defined). The stand-ins
 * themselves are dropped from the result; the real definitions stay where
 * they are in the tree.
 */
function definitionPreamble(tree: Root): string {
  const lines: string[] = []

  const visit = (node: Nodes) => {
    if (node.type === 'definition') lines.push(`[${node.label ?? node.identifier}]: x`)
    else if (node.type === 'footnoteDefinition') lines.push(`[^${node.label ?? node.identifier}]: x`)

    if ('children' in node) for (const child of node.children as Nodes[]) visit(child)
  }

  visit(tree)

  return lines.length > 0 ? `${lines.join('\n')}\n\n` : ''
}

type Positioned = { position?: { end: { column: number; line: number; offset?: number }; start: { column: number; line: number; offset?: number } } }

function positionOf(node: unknown): Positioned['position'] {
  return (node as Positioned).position
}

function shiftPositions(node: Nodes, lineDelta: number, offsetDelta: number) {
  const position = positionOf(node)

  if (position) {
    position.start = {
      ...position.start,
      line: position.start.line + lineDelta,
      ...(position.start.offset !== undefined ? { offset: position.start.offset + offsetDelta } : {}),
    }
    position.end = {
      ...position.end,
      line: position.end.line + lineDelta,
      ...(position.end.offset !== undefined ? { offset: position.end.offset + offsetDelta } : {}),
    }
  }

  if ('children' in node) for (const child of node.children as Nodes[]) shiftPositions(child, lineDelta, offsetDelta)
}

/** Parses `source[from, to)` (which starts at a line start) as a document, in the original coordinates. */
function reparse(source: string, from: number, to: number, line: number, preamble: string): RootContent[] {
  const preambleLines = preamble.split('\n').length - 1
  const root = parseMarkdownSource(preamble + source.slice(from, to))

  shiftPositions(root, line - 1 - preambleLines, from - preamble.length)

  return root.children.filter((node) => (positionOf(node)?.start.offset ?? from) >= from)
}

/**
 * The top-level nodes of `tree` with trapped container markers lifted out
 * (see above). Returns `tree.children` itself when there is nothing to lift,
 * and never mutates `tree`.
 */
export function liftTrappedDirectiveMarkers(
  tree: Root,
  source: string,
  index: SourceIndex,
  presets: ResolvedDirectivePresets,
): RootContent[] {
  const context: Context = { index, presets }
  let children = tree.children
  let preamble: string | undefined
  let start = 0

  for (;;) {
    let position = -1
    let line: number | undefined

    for (let current = start; current < children.length && line === undefined; ++current) {
      line = findTrappedLine(children[current], context)
      if (line !== undefined) position = current
    }

    if (line === undefined) return children

    const block = children[position]
    const blockLine = positionOf(block)?.start.line ?? line
    const blockStart = index.lineStarts[blockLine] ?? 0
    const markerStart = index.lineStarts[line] ?? 0

    preamble ??= definitionPreamble(tree)

    children = [
      ...children.slice(0, position),
      ...reparse(source, blockStart, markerStart, blockLine, preamble),
      ...reparse(source, markerStart, source.length, line, preamble),
    ]
    start = position
  }
}
