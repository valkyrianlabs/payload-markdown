import { stripPositionals } from '../docs/binding.js'
import { attributeToComparable } from '../docs/text.js'

/**
 * `:ref` matching. A reference names its target with `to="…"`, else with its
 * label's plain text, and resolves against the entries and headings of the
 * page; the rules are published in the spec (`inline.ref`) and shared by the
 * renderer and the editor linter.
 */

/** What matching needs of an entry (`DocEntry` has all of it). */
export type RefEntry = {
  fact?: string
  id: string
  key: string
  name: string
  path: readonly string[]
  synthetic?: boolean
  table?: { caption?: string }
}

export type RefMatch<Entry extends RefEntry> =
  | { candidates: Entry[]; entry: Entry; kind: 'entry' }
  | { id: string; kind: 'heading' }
  | { kind: 'none' }

/** The target of a `:ref`: `to` (parsed as inline Markdown) when given, else the label's plain text. */
export function getRefTarget(attributes: Record<string, string>, labelText: string): string {
  const to = attributes.to

  return to !== undefined && to.trim() ? attributeToComparable(to) : labelText
}

function tokens(value: string): string[] {
  return stripPositionals(value).split(' ').filter(Boolean)
}

/**
 * How well `target` names `entry`: lower is better, undefined is no match.
 * -1: the entry's explicit fact id. 0: the entry's key. Otherwise the target's
 * tokens are a suffix of the entry's caption + path tokens that covers the
 * entry's own name, and the score is the number of tokens left uncovered.
 */
export function scoreRefEntry(target: string, entry: RefEntry): number | undefined {
  if (entry.synthetic) return undefined
  if (entry.fact && entry.fact === target) return -1

  const wanted = tokens(target)
  if (wanted.length === 0) return undefined
  if (entry.key && stripPositionals(entry.key) === wanted.join(' ')) return 0

  const own = tokens(entry.path[entry.path.length - 1] ?? entry.name)
  const sequence = [...tokens(entry.table?.caption ?? ''), ...tokens(entry.path.join(' '))]

  if (own.length === 0 || wanted.length < own.length || wanted.length > sequence.length) return undefined

  const offset = sequence.length - wanted.length

  return wanted.every((token, index) => sequence[offset + index] === token) ? offset : undefined
}

/**
 * Resolves `target` on the page. `#id` names an entry id or a heading id
 * exactly. Any other target matches entries by `scoreRefEntry`; the best
 * score wins, and among equals the first entry in document order
 * (`candidates` then holds them all).
 */
export function matchRef<Entry extends RefEntry>(
  target: string,
  entries: readonly Entry[],
  headingIds: readonly string[],
): RefMatch<Entry> {
  if (target.startsWith('#')) {
    const id = target.slice(1)
    const entry = entries.find((candidate) => candidate.id === id)

    if (entry) return { candidates: [entry], entry, kind: 'entry' }
    if (headingIds.includes(id)) return { id, kind: 'heading' }

    return { kind: 'none' }
  }

  let best: number | undefined
  let candidates: Entry[] = []

  for (const entry of entries) {
    const score = scoreRefEntry(target, entry)
    if (score === undefined) continue

    if (best === undefined || score < best) {
      best = score
      candidates = [entry]
    } else if (score === best) candidates.push(entry)
  }

  return candidates.length > 0 ? { candidates, entry: candidates[0], kind: 'entry' } : { kind: 'none' }
}

function describeEntry(entry: RefEntry): string {
  return [entry.table?.caption, ...entry.path].filter(Boolean).join(' ')
}

function quote(value: string): string {
  return `"${value.length > 60 ? `${value.slice(0, 60)}…` : value}"`
}

export function getUnresolvedRefMessage(target: string): string {
  return `Reference ${quote(target)} matches no entry or heading on this page; it is rendered as text.`
}

export function getRefResolveFailedMessage(target: string, error: string): string {
  return `Reference ${quote(target)}: the host's resolve.ref failed (${error.length > 120 ? `${error.slice(0, 120)}…` : error}); it is rendered as text.`
}

export function getUnsafeRefMessage(target: string, href: string): string {
  return `Reference ${quote(target)}: the host resolved it to ${quote(href)}, which is not a safe link (relative, or http, https, mailto, …); it is rendered as text.`
}

export function getAmbiguousRefMessage(target: string, candidates: readonly RefEntry[]): string {
  const names = candidates.map((entry) => quote(describeEntry(entry)))

  return `Reference ${quote(target)} matches ${candidates.length} entries equally well (${names.join(', ')}); it links to the first. Name more of the path (or the table caption) to choose.`
}

/** The `:ref` rules as published in the spec. */
export const REF_SPEC_RULES = [
  'The target is the to attribute (read as inline Markdown: code marks and escapes removed) when it is given, else the label\'s plain text.',
  'A target that starts with "#" names an id: an entry id (a docs-table row or an :::entry) or a heading id of the page, compared exactly.',
  'Any other target is compared with every entry of the page except synthetic tree parents. Normalisation (target and entries): "<…>" positionals removed, whitespace collapsed, then split into space-separated tokens; comparison is case-sensitive.',
  'An entry matches with score -1 when the target equals its explicit fact id; with score 0 when the normalised target equals its key; otherwise when the target\'s tokens equal the last tokens of the entry\'s sequence (the table caption\'s tokens, then the tokens of the path joined by spaces) and cover at least the entry\'s own name (the last path segment). The score is then the number of sequence tokens before the matched ones.',
  'The lowest score wins. Several entries with the lowest score are ambiguous-ref (info): the first in document order is used.',
  'With no match on the page the host is asked (resolve.ref(target), sync or async), once per target and render; a result with a safe href (relative, or an allowed protocol) is used, its title too. A resolver that throws or rejects is ref-resolve-failed (warning). Otherwise unresolved-ref (warning; the message says when the host\'s href was rejected as unsafe). In both cases the label renders as plain inline content.',
  'Without a resolve.ref in the render config (the MCP markdownValidate and markdownWrite tools use the site\'s), every off-page reference is unresolved-ref. The editor linter never asks a host; it takes externalRefs: true to leave such references out.',
  'A resolved reference renders <a class="vl-md-ref" href="#id" title="…">label</a>: an entry\'s title is its summary as plain text; a heading has no title. A label that is plain text and names the target itself (no to) is wrapped in <code>; any other label renders as written. Inside a link the reference renders its label without an anchor.',
]
