import type { Nodes, Parent, PhrasingContent, Text } from 'mdast'
import type { TextDirective } from 'mdast-util-directive'

import type { DiagnosticPlace } from '../../core/diagnostics.js'
import type { SourceIndex } from '../lineScanner.js'
import type { InlineDiagnosticCode, InlineRoleDefinition, InlineRoleName } from './roles.js'

import { getUnknownAttributeWarnings } from '../attributeDiagnostics.js'
import { parseDirectiveAttributesDetailed } from '../attributes.js'
import { isFullFactId } from '../docs/binding.js'
import { phrasingToComparable } from '../docs/text.js'
import { directiveLabelToText } from '../inlineText.js'
import { createSourceIndex, getSplitTextOrigin } from '../lineScanner.js'
import { getInlineRole, INLINE_ROLE_NAMES } from './roles.js'

/**
 * The inline directive scanner: finds `:name[label]{attributes}` in the
 * phrasing content of an mdast tree and turns each one into a
 * `textDirective` node whose children are the label. The renderer runs it on
 * the compiled tree (block markers already lifted, before the layout
 * directives read their content); the editor linter runs it on a copy of its
 * own parse. Both get the same records and reports.
 *
 * Recognition is decided on the source, not on the parsed text, because a
 * text node's value is not its source: escapes and character references are
 * decoded, and soft line breaks lose list or blockquote prefixes. Each text
 * node holding a candidate is mapped back to the source character by
 * character (see `mapTextNode`); a node that cannot be mapped is left alone.
 * The rules, which line-based implementations follow too, are published in
 * the spec (`inline.recognition`).
 */

export type InlineReport = {
  code: InlineDiagnosticCode
  message: string
  place: DiagnosticPlace
  /** Source offsets of what the report is about (the linter's range). */
  range: { from: number; to: number }
  severity?: 'info'
}

/** A fact binding of a `:fact`. `id` is absent when the binding is invalid. */
export type InlineFactBinding = { blank: boolean; field: string; id?: string }

/** One recognised inline directive, in source order (outer before nested). */
export type InlineDirectiveRecord = {
  attributes: Record<string, string>
  end: number
  fact?: InlineFactBinding
  /** The label has inline Markdown of its own (any node other than plain text). */
  hasMarkup: boolean
  /** The label's source as written (between the brackets). */
  labelRaw: string
  /** Label as plain text (nested roles give their labels), whitespace collapsed. */
  labelText: string
  /** Offset of the `:` and of the end of the directive (after `]` or `}`). */
  offset: number
  place: DiagnosticPlace
  /** The directive's source as written. */
  raw: string
  role: InlineRoleName
}

export type InlineScanOptions = {
  /** 1-based source lines that are directive markers in this tree (the linter's unlifted ones). */
  skipLines?: ReadonlySet<number>
}

export type InlineScanResult = {
  records: InlineDirectiveRecord[]
  reports: InlineReport[]
}

/** Data on a `textDirective` the scanner made: the index of its record. */
export type InlineDirectiveData = { vlInline: number }

type TextMap = {
  /** Source offset after the construct each value character came from. */
  ends: number[]
  /** The value character is the same character in the source (not an escape, a reference or a line break). */
  literal: boolean[]
  /** Source offset of the construct each value character came from (the character, `\\`, `&`). */
  starts: number[]
}

/** CommonMark's ASCII punctuation: the characters a backslash escapes. */
const ASCII_PUNCTUATION = new Set('!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~')
const CHARACTER_REFERENCE = /^&(?:#\d{1,7}|#x[\dA-F]{1,6}|[A-Z][\dA-Z]{0,31});/i
const BOUNDARY_BEFORE = /[\w:]/
const FIELD_NAME = /^[A-Z0-9][\w.-]*$/i

const ROLE_PATTERN = new RegExp(`:(${INLINE_ROLE_NAMES.join('|')})\\[`, 'g')

/** Cheap test: could `value` hold an inline directive of a registered role? */
export function mayContainInlineDirective(value: string): boolean {
  ROLE_PATTERN.lastIndex = 0

  return ROLE_PATTERN.test(value)
}

function decodeReference(reference: string): string | undefined {
  if (reference.startsWith('&#')) {
    const code = reference[2] === 'x' || reference[2] === 'X' ? Number.parseInt(reference.slice(3, -1), 16) : Number.parseInt(reference.slice(2, -1), 10)

    // CommonMark: invalid and zero code points become U+FFFD.
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? '�' : String.fromCodePoint(code)
  }

  const decoded = directiveLabelToText(reference)

  return decoded === reference ? undefined : decoded
}

/**
 * Walks `value[vFrom, vTo)` against `source[sFrom, sTo)`: a value character
 * is a source character (literal), the character of a backslash escape, or
 * part of a character reference's decoding. Returns where the walk stopped
 * in the source, or -1 when the two do not line up.
 */
function walkSegment(
  value: string,
  vFrom: number,
  vTo: number,
  source: string,
  sFrom: number,
  sTo: number,
  map: TextMap,
): number {
  let v = vFrom
  let s = sFrom

  while (v < vTo) {
    if (s >= sTo) return -1

    const char = source[s]

    if (char === '\\' && s + 1 < sTo && ASCII_PUNCTUATION.has(source[s + 1]) && value[v] === source[s + 1]) {
      map.starts[v] = s
      map.ends[v] = s + 2
      map.literal[v] = false
      s += 2
      v += 1
      continue
    }

    if (char === '&') {
      const reference = CHARACTER_REFERENCE.exec(source.slice(s, Math.min(sTo, s + 40)))?.[0]
      const decoded = reference ? decodeReference(reference) : undefined

      if (reference && decoded && v + decoded.length <= vTo && value.startsWith(decoded, v)) {
        for (let index = 0; index < decoded.length; ++index) {
          map.starts[v + index] = s
          map.ends[v + index] = s + reference.length
          map.literal[v + index] = false
        }

        s += reference.length
        v += decoded.length
        continue
      }
    }

    if (char !== value[v]) return -1

    map.starts[v] = s
    map.ends[v] = s + 1
    map.literal[v] = true
    s += 1
    v += 1
  }

  return s
}

function isBlank(value: string): boolean {
  return /^[\t ]*$/.test(value)
}

/** Value lines: `[from, to)` of each line and where its line break ends. */
function splitValueLines(value: string): Array<{ from: number; next: number; to: number }> {
  const lines: Array<{ from: number; next: number; to: number }> = []
  const pattern = /\r?\n/g
  let from = 0

  for (let match = pattern.exec(value); match; match = pattern.exec(value)) {
    lines.push({ from, next: match.index + match[0].length, to: match.index })
    from = match.index + match[0].length
  }

  lines.push({ from, next: value.length, to: value.length })

  return lines
}

function mapPositionedText(node: Text, source: string, index: SourceIndex): TextMap | undefined {
  const start = node.position?.start
  const end = node.position?.end

  if (typeof start?.offset !== 'number' || typeof end?.offset !== 'number') return undefined

  const value = node.value
  const map: TextMap = {
    ends: new Array<number>(value.length),
    literal: new Array<boolean>(value.length),
    starts: new Array<number>(value.length),
  }

  if (source.slice(start.offset, end.offset) === value) {
    for (let v = 0; v < value.length; ++v) {
      map.starts[v] = start.offset + v
      map.ends[v] = start.offset + v + 1
      map.literal[v] = value[v] !== '\n' && value[v] !== '\r'
    }

    return map
  }

  const lines = splitValueLines(value)

  // A line break the value has but the source does not (a reference such as &#10;): unmappable.
  if (end.line - start.line !== lines.length - 1) return undefined

  for (let number = 0; number < lines.length; ++number) {
    const line = lines[number]
    const sourceLine = start.line + number
    const lineStart = index.lineStarts[sourceLine]
    const lineText = index.lines[sourceLine]

    if (typeof lineStart !== 'number' || typeof lineText !== 'string') return undefined

    const segmentEnd = number === lines.length - 1 ? end.offset : lineStart + lineText.length
    const fits = (from: number) => {
      const stop = walkSegment(value, line.from, line.to, source, from, segmentEnd, map)

      return stop >= 0 && isBlank(source.slice(stop, segmentEnd))
    }

    if (number === 0) {
      if (!fits(start.offset)) return undefined
    } else {
      // Continuation lines lose their indentation and container prefixes
      // (`> `, list indentation): the content starts at the first offset
      // from which the rest of the line reproduces the value line.
      let found = false

      for (let from = lineStart; from <= segmentEnd && !found; ++from) found = fits(from)
      if (!found) return undefined
    }

    for (let v = line.to; v < line.next; ++v) {
      map.starts[v] = segmentEnd
      map.ends[v] = segmentEnd
      map.literal[v] = false
    }
  }

  return map
}

function sliceMap(map: TextMap, from: number, to: number): TextMap {
  return { ends: map.ends.slice(from, to), literal: map.literal.slice(from, to), starts: map.starts.slice(from, to) }
}

type ScanContext = {
  index: SourceIndex
  maps: Map<Text, null | TextMap>
  options: InlineScanOptions
  records: InlineDirectiveRecord[]
  reports: InlineReport[]
  source: string
}

function getTextMap(node: Text, context: ScanContext): TextMap | undefined {
  const cached = context.maps.get(node)
  if (cached !== undefined) return cached ?? undefined

  let map = mapPositionedText(node, context.source, context.index)

  if (!map) {
    // A piece of a paragraph the directive-line stage split (it has no position of its own).
    const origin = getSplitTextOrigin(node)
    const base = origin && origin.node.value.slice(origin.offset, origin.offset + node.value.length) === node.value
      ? getTextMap(origin.node, context)
      : undefined

    map = base ? sliceMap(base, origin!.offset, origin!.offset + node.value.length) : undefined
  }

  context.maps.set(node, map ?? null)

  return map
}

function lineOf(index: SourceIndex, offset: number): number {
  let low = 1
  let high = index.lineStarts.length - 1

  while (low < high) {
    const middle = Math.ceil((low + high) / 2)

    if (index.lineStarts[middle] <= offset) low = middle
    else high = middle - 1
  }

  return low
}

function placeOf(index: SourceIndex, offset: number): DiagnosticPlace {
  const line = lineOf(index, offset)

  return { column: offset - index.lineStarts[line] + 1, line }
}

function pointAt(index: SourceIndex, offset: number) {
  const { column, line } = placeOf(index, offset)

  return { column, line, offset }
}

/**
 * An autolink (`<https://…>`) or a GFM literal one (`https://…`, `www.…`):
 * its text is the URL, never prose. Written links start with `[`.
 */
function isAutolink(node: { position?: { start: { offset?: number } }; type: string }, context: ScanContext): boolean {
  if (node.type !== 'link') return false

  const start = node.position?.start.offset

  return typeof start !== 'number' || context.source[start] !== '['
}

/** List and blockquote prefixes before a line's content (`> `, `- `, `1. `). */
const CONTAINER_PREFIX = /^(?:\s*(?:[>\-+*]|\d{1,9}[.)])(?=\s|$))*\s*/

/** A source line that is a block directive marker: never scanned (its `[label]` is not prose). */
function isDirectiveLine(context: ScanContext, line: number): boolean {
  if (context.options.skipLines?.has(line)) return true

  return (context.index.lines[line] ?? '').replace(CONTAINER_PREFIX, '').startsWith('::')
}

function isText(node: { type: string } | undefined): node is Text {
  return node?.type === 'text'
}

function hasChildren(node: object): node is Parent {
  return 'children' in node && Array.isArray(node.children)
}

/** Nodes the scanner never looks into: code, raw HTML, leaf directives (their labels), its own nodes. */
const OPAQUE_TYPES = new Set(['code', 'html', 'inlineCode', 'leafDirective', 'textDirective', 'vlLayoutToken', 'yaml'])

/** Inline nodes a label may contain without its brackets counting (they are not text in the source). */
const ATOMIC_INLINE_TYPES = new Set(['break', 'footnoteReference', 'html', 'image', 'imageReference', 'inlineCode', 'textDirective'])

type LabelEnd =
  | { child: number; index: number; kind: 'end' }
  | { kind: 'crosses' | 'skip' | 'unclosed' }

/**
 * Brackets of the descendants of an inline node (emphasis, link, …), in
 * source order: they count toward the label's balance, but the label cannot
 * end inside them.
 */
function countNestedBrackets(node: Nodes, depth: number, context: ScanContext): 'crosses' | 'skip' | number {
  if (ATOMIC_INLINE_TYPES.has(node.type)) return depth

  if (isText(node)) {
    const map = getTextMap(node, context)
    if (!map) return 'skip'

    for (let v = 0; v < node.value.length; ++v) {
      if (!map.literal[v]) continue
      if (node.value[v] === '[') depth += 1
      else if (node.value[v] === ']' && --depth === 0) return 'crosses'
    }

    return depth
  }

  if (!hasChildren(node)) return depth

  for (const child of node.children) {
    const next = countNestedBrackets(child, depth, context)
    if (typeof next !== 'number') return next
    depth = next
  }

  return depth
}

/**
 * Finds the `]` that closes the label opened at `children[child]` value
 * index `from`: unescaped brackets of the parent's text, and of the text
 * inside its inline children, balance in source order; code spans and raw
 * HTML do not count. The closing bracket must be in a direct text child.
 */
function findLabelEnd(parent: Parent, child: number, from: number, context: ScanContext): LabelEnd {
  let depth = 1

  for (let position = child; position < parent.children.length; ++position) {
    const node = parent.children[position]

    if (isText(node)) {
      const map = getTextMap(node, context)
      if (!map) return { kind: 'skip' }

      for (let v = position === child ? from : 0; v < node.value.length; ++v) {
        const char = node.value[v]

        // A label never runs into a block directive marker line (the linter's tree still has them).
        if (char === '\n' && isDirectiveLine(context, lineOf(context.index, map.starts[v]) + 1)) return { kind: 'unclosed' }
        if (!map.literal[v]) continue
        if (char === '[') depth += 1
        else if (char === ']' && --depth === 0) return { child: position, index: v, kind: 'end' }
      }

      continue
    }

    const next = countNestedBrackets(node, depth, context)
    if (typeof next !== 'number') return { kind: next }
    depth = next
  }

  return { kind: 'unclosed' }
}

/**
 * Offset of the `}` that closes the `{` at `open`, or -1 before `limit`:
 * the attribute grammar of block directives (quotes group, a backslash
 * escapes inside quotes, braces nest).
 */
export function findAttributeBlockEnd(source: string, open: number, limit: number): number {
  let depth = 0
  let escaped = false
  let quote: null | string = null

  for (let offset = open; offset < limit; ++offset) {
    const char = source[offset]

    if (escaped) {
      escaped = false
      continue
    }

    if (char === '\\' && quote) {
      escaped = true
      continue
    }

    if ((char === '"' || char === "'") && quote === null) {
      quote = char
      continue
    }

    if (char === quote) {
      quote = null
      continue
    }

    if (quote) continue

    if (char === '{') depth += 1
    else if (char === '}' && --depth === 0) return offset
  }

  return -1
}

type AttributeEnd = 'crosses' | 'unclosed' | { child: number; index: number }

/**
 * Where the directive ends when `{` follows its `]`: the block is read from
 * the source up to its `}` on the same line (and inside the parent), and may
 * cover other inline nodes (`<vault>` placeholders, code spans in quoted
 * values); the `}` itself must be literal text.
 */
function findAttributeEnd(parent: Parent, child: number, open: number, context: ScanContext): AttributeEnd {
  const { index, source } = context
  const line = lineOf(index, open)
  const parentEnd = parent.position?.end.offset
  const lineEnd = index.lineStarts[line] + (index.lines[line]?.length ?? 0)
  const close = findAttributeBlockEnd(source, open, Math.min(lineEnd, typeof parentEnd === 'number' ? parentEnd : lineEnd))

  if (close < 0) return 'unclosed'

  for (let position = child; position < parent.children.length; ++position) {
    const node = parent.children[position]

    if (isText(node)) {
      const map = getTextMap(node, context)
      if (!map) return 'crosses'

      for (let v = 0; v < node.value.length; ++v)
        if (map.starts[v] === close && map.literal[v] && node.value[v] === '}') return { child: position, index: v }

      if ((map.starts[node.value.length - 1] ?? -1) > close) return 'crosses'
      continue
    }

    const end = (node as { position?: { end: { offset?: number } } }).position?.end.offset
    if (typeof end !== 'number' || end > close) return 'crosses'
  }

  return 'crosses'
}

function makeText(value: string, map: TextMap, context: ScanContext): Text {
  const node: Text = {
    type: 'text',
    position: {
      end: pointAt(context.index, map.ends[map.ends.length - 1]),
      start: pointAt(context.index, map.starts[0]),
    },
    value,
  }

  context.maps.set(node, map)

  return node
}

/** `value[from, to)` of a mapped text node as a new node (undefined when empty). */
function textPiece(node: Text, map: TextMap, from: number, to: number, context: ScanContext): Text | undefined {
  if (from >= to) return undefined

  return makeText(node.value.slice(from, to), sliceMap(map, from, to), context)
}

function quote(value: string): string {
  return `"${value.length > 60 ? `${value.slice(0, 60)}…` : value}"`
}

export function getMalformedInlineMessage(problem: 'attributes' | 'crosses' | 'unclosed', role: string): string {
  switch (problem) {
    case 'attributes':
      return `Inline directive ":${role}" has a {…} block that does not close on its line; it is rendered as text.`
    case 'crosses':
      return `Inline directive ":${role}" closes its [label] or {…} inside other inline Markdown (emphasis, a link, …); it is rendered as text.`
    default:
      return `Inline directive ":${role}[" has no closing "]"; it is rendered as text.`
  }
}

function getEmptyLabelMessage(role: InlineRoleDefinition): string {
  const what = role.name === 'kbd' ? 'the keys' : role.name === 'ref' ? 'the entry to link to' : 'the version'

  return `":${role.name}[]" needs a label (${what}); it is rendered as text.`
}

function stringAttributes(attributes: Record<string, boolean | string>): Record<string, string> {
  const out: Record<string, string> = {}

  for (const [key, value] of Object.entries(attributes))
    Object.defineProperty(out, key, { configurable: true, enumerable: true, value: String(value), writable: true })

  return out
}

/** Validates a `:fact` binding (syntax only; the renderer never reads facts). */
function checkFact(
  attributes: Record<string, string>,
  labelText: string,
): { binding: InlineFactBinding; reports: Array<{ code: InlineDiagnosticCode; message: string; severity?: 'info' }> } {
  const reports: Array<{ code: InlineDiagnosticCode; message: string; severity?: 'info' }> = []
  const id = attributes.id?.trim()
  const field = attributes.field?.trim()
  let valid = true

  if (id === undefined || id === '') {
    valid = false
    reports.push({ code: 'invalid-binding', message: 'Invalid binding: ":fact" needs id="<source>:<id>".' })
  } else if (!isFullFactId(id)) {
    valid = false
    reports.push({ code: 'invalid-binding', message: `Invalid binding: ":fact" id ${quote(id)} must be a full fact id "<source>:<id>".` })
  }

  if (field !== undefined && !FIELD_NAME.test(field)) {
    valid = false
    reports.push({
      code: 'invalid-binding',
      message: `Invalid binding: ":fact" field ${quote(field)} must be a field name (a letter or digit, then letters, digits, "_", "." or "-").`,
    })
  }

  const blank = labelText === ''

  if (valid && blank)
    reports.push({ code: 'blank-fact', message: `":fact" ${quote(id)} is blank; pmdocs facts fill writes it.`, severity: 'info' })

  return { binding: { blank, field: field && FIELD_NAME.test(field) ? field : 'value', ...(valid ? { id } : {}) }, reports }
}

function report(
  context: ScanContext,
  code: InlineDiagnosticCode,
  message: string,
  offset: number,
  to: number,
  severity?: 'info',
) {
  context.reports.push({
    code,
    message,
    place: placeOf(context.index, offset),
    range: { from: offset, to: Math.max(offset, to) },
    ...(severity ? { severity } : {}),
  })
}

/** The candidate at `node.value[at]` (`:name[`) is written literally, after a boundary, on a prose line. */
function isCandidate(map: TextMap, at: number, length: number, context: ScanContext): boolean {
  const start = map.starts[at]

  for (let offset = 0; offset < length; ++offset)
    if (!map.literal[at + offset] || map.starts[at + offset] !== start + offset) return false

  if (start > 0 && BOUNDARY_BEFORE.test(context.source[start - 1])) return false

  return !isDirectiveLine(context, lineOf(context.index, start))
}

/**
 * Tries the candidate at `children[child]` value index `at`. Returns the
 * index to continue scanning from when it became a directive, or undefined
 * when it stays text.
 */
function readCandidate(parent: Parent, child: number, at: number, name: InlineRoleName, context: ScanContext): number | undefined {
  const node = parent.children[child] as Text
  const map = getTextMap(node, context)!
  const role = getInlineRole(name)!
  const open = at + name.length + 2
  const colon = map.starts[at]
  const labelEnd = findLabelEnd(parent, child, open, context)

  if (labelEnd.kind === 'skip') return undefined

  if (labelEnd.kind !== 'end') {
    report(context, 'malformed-inline-directive', getMalformedInlineMessage(labelEnd.kind, name), colon, colon + name.length + 2)
    return undefined
  }

  const closeNode = parent.children[labelEnd.child] as Text
  const closeMap = getTextMap(closeNode, context)!
  let after = { child: labelEnd.child, index: labelEnd.index + 1 }
  let rawAttributes = ''

  if (closeNode.value[after.index] === '{' && closeMap.literal[after.index]) {
    const braceOpen = closeMap.starts[after.index]
    const attributeEnd = findAttributeEnd(parent, labelEnd.child, braceOpen, context)

    if (typeof attributeEnd !== 'object') {
      const problem = attributeEnd === 'unclosed' ? 'attributes' : 'crosses'
      report(context, 'malformed-inline-directive', getMalformedInlineMessage(problem, name), colon, braceOpen + 1)
      return undefined
    }

    const endNode = parent.children[attributeEnd.child] as Text
    const endOffset = getTextMap(endNode, context)!.starts[attributeEnd.index]

    rawAttributes = context.source.slice(braceOpen, endOffset + 1)
    after = { child: attributeEnd.child, index: attributeEnd.index + 1 }
  }

  const afterNode = parent.children[after.child] as Text
  const afterMap = getTextMap(afterNode, context)!
  const end = after.index < afterNode.value.length ? afterMap.starts[after.index] : afterMap.ends[after.index - 1]
  const raw = context.source.slice(colon, end)

  // The label: the rest of the opening text node, the nodes between, the start of the closing one.
  const label: PhrasingContent[] =
    labelEnd.child === child
      ? [textPiece(node, map, open, labelEnd.index, context)].filter((piece): piece is Text => Boolean(piece))
      : [
          textPiece(node, map, open, node.value.length, context),
          ...(parent.children.slice(child + 1, labelEnd.child) as PhrasingContent[]),
          textPiece(closeNode, closeMap, 0, labelEnd.index, context),
        ].filter((piece): piece is PhrasingContent => Boolean(piece))

  const labelText = phrasingToComparable(label)

  if (labelText === '' && role.emptyLabel === 'required') {
    report(context, 'empty-inline-label', getEmptyLabelMessage(role), colon, end)
    return undefined
  }

  const parsed = parseDirectiveAttributesDetailed(rawAttributes)
  const attributes = stringAttributes(parsed.attributes)
  const recordIndex = context.records.length
  const record: InlineDirectiveRecord = {
    attributes,
    end,
    hasMarkup: label.some((piece) => piece.type !== 'text'),
    labelRaw: context.source.slice(colon + name.length + 2, closeMap.starts[labelEnd.index]),
    labelText,
    offset: colon,
    place: placeOf(context.index, colon),
    raw,
    role: name,
  }

  context.records.push(record)

  for (const message of getUnknownAttributeWarnings(`:${name}`, role.attributes, parsed.attributes))
    report(context, 'unknown-inline-attribute', message, colon, end)

  const directive: TextDirective = {
    name,
    type: 'textDirective',
    attributes,
    children: label,
    data: { vlInline: recordIndex } as TextDirective['data'],
    position: { end: pointAt(context.index, end), start: pointAt(context.index, colon) },
  }

  const replacement = (
    [
      textPiece(node, map, 0, at, context),
      directive,
      textPiece(afterNode, afterMap, after.index, afterNode.value.length, context),
    ] as Array<PhrasingContent | undefined>
  ).filter((piece): piece is PhrasingContent => Boolean(piece))

  parent.children.splice(child, after.child - child + 1, ...(replacement as Parent['children']))

  // Roles nested in the label are directives too (`:ref[:kbd[x]]`).
  scanParent(directive, context)

  // The label's plain text with nested roles reduced to their labels.
  record.labelText = phrasingToComparable(directive.children)

  if (name === 'fact') {
    const checked = checkFact(attributes, record.labelText)

    record.fact = checked.binding
    for (const problem of checked.reports) report(context, problem.code, problem.message, colon, end, problem.severity)
  }

  return replacement.indexOf(directive) + child + 1
}

function scanText(parent: Parent, child: number, context: ScanContext): number {
  const node = parent.children[child] as Text
  const pattern = new RegExp(ROLE_PATTERN.source, 'g')

  for (let match = pattern.exec(node.value); match; match = pattern.exec(node.value)) {
    const map = getTextMap(node, context)
    if (!map) return child + 1

    if (!isCandidate(map, match.index, match[0].length, context)) {
      pattern.lastIndex = match.index + 1
      continue
    }

    const next = readCandidate(parent, child, match.index, match[1] as InlineRoleName, context)
    if (next !== undefined) return next

    pattern.lastIndex = match.index + 1
  }

  return child + 1
}

function scanParent(parent: Parent, context: ScanContext) {
  let child = 0

  while (child < parent.children.length) {
    const node = parent.children[child]

    if (isText(node)) {
      child = mayContainInlineDirective(node.value) ? scanText(parent, child, context) : child + 1
      continue
    }

    if (hasChildren(node) && !OPAQUE_TYPES.has(node.type) && !isAutolink(node, context)) scanParent(node, context)
    child += 1
  }
}

/**
 * Turns every inline directive in `tree` into a `textDirective` node (in
 * place) and returns the records and diagnostics, in source order.
 */
export function transformInlineDirectives(tree: Parent, source: string, options: InlineScanOptions = {}): InlineScanResult {
  // Candidates are literal `:name[` in the source: without one there is nothing to map.
  if (!mayContainInlineDirective(source)) return { records: [], reports: [] }

  const context: ScanContext = {
    index: createSourceIndex(source),
    maps: new Map(),
    options,
    records: [],
    reports: [],
    source,
  }

  scanParent(tree, context)

  return { records: context.records, reports: context.reports }
}

export function getInlineRecordIndex(node: { data?: unknown }): number | undefined {
  const index = (node.data as InlineDirectiveData | undefined)?.vlInline

  return typeof index === 'number' ? index : undefined
}
