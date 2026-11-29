import type { Element, ElementContent, Parent, Root, RootContent } from 'hast'
import type { Options as RemarkRehypeOptions } from 'remark-rehype'

import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

import type { DocEntry } from '../../core/renderData.js'
import type { MarkdownRenderConfig } from '../../types/core.js'
import type { DirectiveRenderStore, DirectiveReport } from '../types.js'
import type { InlineDirectiveRecord } from './scan.js'

import { phrasingToComparable } from '../docs/text.js'
import { getSafeHref } from '../urls.js'
import {
  getAmbiguousRefMessage,
  getRefResolveFailedMessage,
  getRefTarget,
  getUnresolvedRefMessage,
  getUnsafeRefMessage,
  matchRef,
} from './refs.js'
import { getInlineRecordIndex, transformInlineDirectives } from './scan.js'

/**
 * The hast side of inline directives. remark-rehype turns each role into a
 * `span[data-vl-inline]` holding its label (a `:fact` into its label alone);
 * after sanitizing and every directive's `applyHast`, `applyInlineRoles`
 * builds the final elements and copies `:since` / `:deprecated` into their
 * entries, and `resolveInlineRefs` links the references once the page's
 * entries are final. Raw HTML cannot forge the marker: `data-*` attributes
 * on authored HTML are removed at the trust boundary.
 */

export const INLINE_STORE_KEY = 'inline'

type Handlers = NonNullable<RemarkRehypeOptions['handlers']>
type Handler = NonNullable<Handlers['textDirective']>

const textDirectiveHandler: Handler = (state, node) => {
  const index = getInlineRecordIndex(node)
  const children = state.all(node)

  // A fact is its label: no element, no trace of the binding.
  if ((node as { name?: string }).name === 'fact' || index === undefined) return children

  const element: Element = { type: 'element', children, properties: { dataVlInline: String(index) }, tagName: 'span' }

  state.patch(node, element)

  return state.applyData(node, element)
}

/** remark-rehype handlers for the nodes the inline scanner makes. */
export const inlineDirectiveHandlers: Handlers = { textDirective: textDirectiveHandler }

function element(tagName: string, properties: Element['properties'], children: ElementContent[] = []): Element {
  return { type: 'element', children, properties, tagName }
}

function text(value: string): ElementContent {
  return { type: 'text', value }
}

function isElement(node: unknown): node is Element {
  return Boolean(node) && typeof node === 'object' && (node as Element).type === 'element'
}

/**
 * Keys of a `:kbd` label: separated by "+", whitespace around a key ignored.
 * A "+" where a key is expected (at the start, or right after a separator)
 * is the plus key itself, so `Ctrl++` is Ctrl and +.
 */
export function splitKeys(label: string): string[] {
  const keys: string[] = []
  let current = ''
  let afterSeparator = false

  for (const char of label) {
    if (char === '+' && current.trim()) {
      keys.push(current.trim())
      current = ''
      afterSeparator = true
      continue
    }

    current += char
  }

  if (current.trim()) keys.push(current.trim())
  else if (afterSeparator) keys.push('+')

  return keys
}

function kbdElement(record: InlineDirectiveRecord): Element {
  const keys = splitKeys(record.labelText)
  const children: ElementContent[] = []

  keys.forEach((key, index) => {
    if (index > 0) children.push(text('+'))
    children.push(element('kbd', {}, [text(key)]))
  })

  return element('kbd', { className: ['vl-md-kbd'] }, children)
}

function versionElement(record: InlineDirectiveRecord): Element {
  const version = record.labelText

  if (record.role === 'since')
    return element('span', { className: ['vl-md-version', 'vl-md-since'], dataSince: version }, [text(`Since ${version}`)])

  return element('span', { className: ['vl-md-version', 'vl-md-deprecated'], dataDeprecated: version }, [
    text(version ? `Deprecated in ${version}` : 'Deprecated'),
  ])
}

function getRecords(store: DirectiveRenderStore): InlineDirectiveRecord[] {
  return (store.get(INLINE_STORE_KEY) as InlineDirectiveRecord[] | undefined) ?? []
}

function getRecord(node: Element, records: readonly InlineDirectiveRecord[]): InlineDirectiveRecord | undefined {
  const marker = node.properties?.dataVlInline

  return typeof marker === 'string' && /^\d+$/.test(marker) ? records[Number(marker)] : undefined
}

/** The entry an element of a docs-table row, a detail row or an entry block belongs to. */
function getOwnEntry(node: Element, entries: ReadonlyMap<string, DocEntry>): DocEntry | undefined {
  const detail = node.properties?.dataEntryDetail
  if (typeof detail === 'string') return entries.get(detail)

  const id = node.properties?.id

  return node.properties?.dataEntry !== undefined && typeof id === 'string' ? entries.get(id) : undefined
}

/** `:since` / `:deprecated` inside an entry that does not state the field itself. */
function copyVersionField(entry: DocEntry, record: InlineDirectiveRecord) {
  const key = record.role
  if (entry.fields[key]?.trim()) return

  const bare = key === 'deprecated' && record.labelText === ''

  entry.fields[key] = bare ? 'true' : record.labelRaw.trim()
  entry.values[key] = bare ? 'true' : record.labelText
}

/** `inLink`: the reference sits inside a link (authored, or a table's name anchor) and gets no anchor of its own. */
type PendingRef = { inLink: boolean; node: Element; record: InlineDirectiveRecord }

/** State the two passes share (kept in the render store). */
type InlineHastState = { refs: PendingRef[]; touched: boolean; unwrap: WeakSet<Element> }

const STATE_KEY = 'inline-hast'

function unwrapMarked(tree: Root, unwrap: WeakSet<Element>) {
  const walk = (parent: Parent) => {
    for (let index = 0; index < parent.children.length; ++index) {
      const child = parent.children[index]
      if (!isElement(child)) continue

      walk(child)

      if (unwrap.has(child)) {
        parent.children.splice(index, 1, ...(child.children as RootContent[]))
        index += child.children.length - 1
      }
    }
  }

  walk(tree)
}

/**
 * First pass, after every `applyHast` and before any `finalizeHast`: key
 * caps and version badges are built, `:since` / `:deprecated` are copied
 * into the entry they sit in (`entries` is final apart from that), and
 * references are collected for `resolveInlineRefs`.
 */
export function applyInlineRoles(tree: Root, store: DirectiveRenderStore, entries: readonly DocEntry[]) {
  const records = getRecords(store)
  const state: InlineHastState = { refs: [], touched: records.length > 0, unwrap: new WeakSet() }

  store.set(STATE_KEY, state)
  if (records.length === 0) return

  const entriesById = new Map(entries.map((entry) => [entry.id, entry]))

  const walk = (parent: Parent, entry: DocEntry | undefined, inLink: boolean) => {
    for (const child of parent.children) {
      if (!isElement(child)) continue

      const record = getRecord(child, records)
      const own = getOwnEntry(child, entriesById) ?? entry

      walk(child, own, inLink || child.tagName === 'a')

      if (!record) {
        if (child.properties?.dataVlInline !== undefined) state.unwrap.add(child)
        continue
      }

      if (record.role === 'kbd') Object.assign(child, kbdElement(record))
      else if (record.role === 'since' || record.role === 'deprecated') {
        Object.assign(child, versionElement(record))
        if (own) copyVersionField(own, record)
      } else if (record.role === 'ref') state.refs.push({ inLink, node: child, record })
      else state.unwrap.add(child)
    }
  }

  walk(tree, undefined, false)
}

const markdownParser = unified().use(remarkParse).use(remarkGfm).freeze()

/** Plain text of a Markdown snippet (an entry summary), inline roles reduced to their labels. */
export function markdownToPlainText(markdown: string): string {
  if (!markdown.trim()) return ''

  const tree = markdownParser.parse(markdown)

  transformInlineDirectives(tree, markdown)

  return phrasingToComparable(tree.children)
}

function linkTo(pending: PendingRef, href: string, title: string | undefined, unwrap: WeakSet<Element>) {
  const { node, record } = pending

  if (pending.inLink) {
    unwrap.add(node)
    return
  }

  const codeLabel = !record.hasMarkup && record.attributes.to === undefined
  const children = codeLabel ? [element('code', {}, node.children)] : node.children

  node.tagName = 'a'
  node.properties = { className: ['vl-md-ref'], href, ...(title ? { title } : {}) }
  node.children = children
}

/**
 * Second pass, after the definitions' `finalizeHast`: each reference links
 * to the entry or heading it names, else to what the host resolves, else it
 * is reported and its label stays as plain content.
 */
export async function resolveInlineRefs(
  tree: Root,
  store: DirectiveRenderStore,
  context: {
    config: MarkdownRenderConfig
    entries: readonly DocEntry[]
    headingIds: readonly string[]
    report: (report: { place: NonNullable<DirectiveReport['place']> } & DirectiveReport) => void
  },
) {
  const state = store.get(STATE_KEY) as InlineHastState | undefined
  if (!state?.touched) return

  // One question per target and render; a resolver that throws or rejects is reported, never fatal.
  const hostResults = new Map<string, Promise<{ error: string } | { value: unknown }>>()
  const ask = (resolver: NonNullable<NonNullable<MarkdownRenderConfig['resolve']>['ref']>, target: string) => {
    let result = hostResults.get(target)

    if (!result) {
      result = (async () => {
        try {
          return { value: await resolver(target) }
        } catch (error) {
          return { error: error instanceof Error ? error.message : String(error) }
        }
      })()
      hostResults.set(target, result)
    }

    return result
  }

  for (const pending of state.refs) {
    const { record } = pending
    const target = getRefTarget(record.attributes, record.labelText)
    const match = matchRef(target, context.entries, context.headingIds)

    if (match.kind === 'entry') {
      if (match.candidates.length > 1)
        context.report({
          code: 'ambiguous-ref',
          message: getAmbiguousRefMessage(target, match.candidates),
          place: record.place,
          severity: 'info',
        })

      linkTo(pending, `#${match.entry.id}`, markdownToPlainText(match.entry.summary ?? '') || undefined, state.unwrap)
      continue
    }

    if (match.kind === 'heading') {
      linkTo(pending, `#${match.id}`, undefined, state.unwrap)
      continue
    }

    const resolver = context.config.resolve?.ref
    const answer = resolver ? await ask(resolver, target) : { value: undefined }

    if ('error' in answer) {
      context.report({ code: 'ref-resolve-failed', message: getRefResolveFailedMessage(target, answer.error), place: record.place })
      state.unwrap.add(pending.node)
      continue
    }

    const authored = (answer.value as { href?: unknown } | null | undefined)?.href
    const href = getSafeHref(authored)

    if (href) {
      const title = (answer.value as { title?: unknown }).title

      linkTo(pending, href, typeof title === 'string' && title.trim() ? title.trim() : undefined, state.unwrap)
      continue
    }

    const unsafe = typeof authored === 'string' && authored.trim() ? authored.trim() : undefined

    context.report({
      code: 'unresolved-ref',
      message: unsafe ? getUnsafeRefMessage(target, unsafe) : getUnresolvedRefMessage(target),
      place: record.place,
    })
    state.unwrap.add(pending.node)
  }

  unwrapMarked(tree, state.unwrap)
}
