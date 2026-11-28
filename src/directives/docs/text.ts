import type { Nodes, PhrasingContent, TableCell } from 'mdast'

import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

import { directiveLabelToText } from '../inlineText.js'

const markdownParser = unified().use(remarkParse).use(remarkGfm).freeze()

/** Characters that can make a value more than plain text in Markdown. */
const INLINE_MARKDOWN_PATTERN = /[\\`*_~&<[\]!@]|:\/\/|www\./i

/** Keeps a parsed value inline (see `directiveLabelToText`). */
const INLINE_GUARD = ' '

function plainText(node: Nodes): string {
  switch (node.type) {
    case 'break':
      return ' '
    case 'html':
      return ''
    case 'image':
    case 'imageReference':
      return node.alt ?? ''
    case 'inlineCode':
    case 'text':
      return node.value
    default:
      return 'children' in node ? (node.children as Nodes[]).map(plainText).join('') : ''
  }
}

/** Collapses whitespace runs to one space and trims. */
export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

/**
 * The comparable value of inline Markdown: plain text with code marks,
 * emphasis markers, escapes and HTML tags removed, references decoded, and
 * whitespace collapsed.
 */
export function phrasingToComparable(nodes: readonly Nodes[]): string {
  return collapseWhitespace(nodes.map(plainText).join(''))
}

/**
 * Parses an attribute value as inline Markdown. Values without Markdown
 * syntax become one text node without running the parser.
 */
export function parseInlineMarkdown(value: string): PhrasingContent[] {
  if (!INLINE_MARKDOWN_PATTERN.test(value)) return value ? [{ type: 'text', value }] : []

  const tree = markdownParser.parse(`${INLINE_GUARD}${value}`)
  const children: PhrasingContent[] = []

  for (const block of tree.children) {
    if (block.type !== 'paragraph') continue
    if (children.length > 0) children.push({ type: 'text', value: ' ' })
    children.push(...block.children)
  }

  const first = children[0]

  if (first?.type === 'text' && first.value.startsWith(INLINE_GUARD)) {
    const rest = first.value.slice(INLINE_GUARD.length)
    if (rest) children[0] = { ...first, value: rest }
    else children.shift()
  }

  stripPositions(children)

  return children
}

function stripPositions(nodes: readonly Nodes[]) {
  for (const node of nodes) {
    delete (node as { position?: unknown }).position
    if ('children' in node) stripPositions(node.children as Nodes[])
  }
}

/** Comparable value of an attribute value (parsed as inline Markdown). */
export function attributeToComparable(value: string): string {
  if (!INLINE_MARKDOWN_PATTERN.test(value)) return collapseWhitespace(value)

  return phrasingToComparable(parseInlineMarkdown(value))
}

/**
 * The Markdown source of a table cell as authored: from its first to its last
 * inline node (no surrounding pipes or padding). Blank cells give `""`.
 */
export function getCellSource(cell: TableCell, source: string): string {
  const first = cell.children[0]?.position?.start.offset
  const last = cell.children[cell.children.length - 1]?.position?.end.offset

  if (typeof first !== 'number' || typeof last !== 'number' || last < first) return phrasingToComparable(cell.children)

  return source.slice(first, last).trim()
}

/**
 * Splits a type value into alternatives at `|`. A `|` preceded by a
 * backslash in the value is literal (`\|`).
 */
export function splitTypeAlternatives(value: string): string[] {
  const parts: string[] = []
  let current = ''

  for (let index = 0; index < value.length; ++index) {
    const char = value[index]

    if (char === '\\' && value[index + 1] === '|') {
      current += '|'
      index += 1
      continue
    }

    if (char === '|') {
      parts.push(current)
      current = ''
      continue
    }

    current += char
  }

  parts.push(current)

  return parts.map((part) => part.trim()).filter(Boolean)
}

/**
 * Plain text of an entry name or table caption written in `[…]`: like any
 * directive label (code marks, emphasis and escapes are removed), except that
 * `<…>` is literal text, so `[set <vault>]` keeps its positional.
 */
export function referenceLabelToText(raw: string): string {
  let out = ''
  let code = 0

  for (let index = 0; index < raw.length; ++index) {
    const char = raw[index]

    if (char === '\\' && code === 0) {
      out += char + (raw[index + 1] ?? '')
      index += 1
      continue
    }

    if (char === '`') {
      let run = 1
      while (raw[index + run] === '`') run += 1

      if (code === 0) code = run
      else if (code === run) code = 0

      out += raw.slice(index, index + run)
      index += run - 1
      continue
    }

    out += char === '<' && code === 0 ? '\\<' : char
  }

  return collapseWhitespace(directiveLabelToText(out))
}
