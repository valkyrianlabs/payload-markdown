/**
 * Code fence meta: the info string after the language (```` ```ts title="a.ts" {2} ````).
 *
 * One pure parser shared by the renderer (rehypeShikiCodeBlocks), the editor
 * linter and, ported line for line, the skills' Python checker, so all three
 * read the same tokens and report the same diagnostics.
 *
 * Grammar: whitespace-separated tokens (a quoted value or a `{…}` group may
 * hold spaces).
 *
 * - `title="…"`, `title='…'` or `title=word`: a caption above the block (text, never HTML)
 * - `{3-4}`, `{1,3-5}`: highlighted lines (1-based, inclusive ranges)
 * - `ins={6}`, `del={2-3}`: inserted / removed line marks
 * - `wrap`: soft-wrap long lines; `nolines`: no line numbers; `terminal`: a terminal session
 *
 * Unknown tokens are ignored (`unknown-code-meta`); a malformed range group
 * or an unterminated quoted value is ignored as a whole (`invalid-code-meta`).
 * Both are info: meta problems never fail a strict check, because content
 * written before meta was read (```` ```jsx {props} ````) rendered cleanly. Lines past the end of
 * the block are ignored silently, since the parser does not know its length.
 */

export const CODE_META_FLAGS = ['nolines', 'terminal', 'wrap'] as const
export const CODE_META_RANGE_KEYS = ['del', 'ins'] as const
export const CODE_META_CODES = ['unknown-code-meta', 'invalid-code-meta'] as const

export type CodeMetaCode = (typeof CODE_META_CODES)[number]

export type CodeMeta = {
  del: number[]
  highlight: number[]
  ins: number[]
  nolines: boolean
  terminal: boolean
  title?: string
  wrap: boolean
}

export type CodeMetaReport = {
  code: CodeMetaCode
  message: string
  /** Always `info`: fence meta problems never fail a strict check. */
  severity: 'info'
}

export type ParsedCodeMeta = {
  meta: CodeMeta
  reports: CodeMetaReport[]
}

/** A meta token: a `{…}` group, `key=value` (quoted, braced or bare), or a bare word. */
const TOKEN_PATTERN = /\{[^}]*\}?|[^\s=]+=(?:"[^"]*"?|'[^']*'?|\{[^}]*\}?|\S*)|\S+/g
/** Upper bound on one range, so `{1-999999999}` cannot allocate a huge line list. */
export const CODE_META_MAX_LINE = 10_000

export function createEmptyCodeMeta(): CodeMeta {
  return { del: [], highlight: [], ins: [], nolines: false, terminal: false, wrap: false }
}

export function getUnknownCodeMetaMessage(token: string): string {
  return `Unknown code fence meta "${token}"; it is ignored. Known: title="…", {lines}, ins={lines}, del={lines}, wrap, nolines, terminal.`
}

export function getInvalidCodeMetaMessage(token: string): string {
  return `Invalid line range "${token}" in code fence meta; write 1-based lines and ranges such as {3}, {1,3-5} or ins={6}. It is ignored.`
}

export function getUnterminatedCodeMetaMessage(token: string): string {
  return `Unterminated quoted value in code fence meta "${token}"; it is ignored. Close the quote: title="…".`
}

export function tokenizeCodeMeta(meta: string): string[] {
  return meta.match(TOKEN_PATTERN) ?? []
}

/**
 * Lines of a `{…}` group, or `undefined` when it is malformed: not braced,
 * empty, an item that is not `n` or `a-b`, a zero, a reversed range, or a
 * line beyond `CODE_META_MAX_LINE`.
 */
export function parseCodeMetaRange(value: string): number[] | undefined {
  const match = /^\{([^}]*)\}$/.exec(value)
  if (!match) return undefined

  const items = match[1].split(',').map((item) => item.trim())
  if (items.length === 0 || items.some((item) => !item)) return undefined

  const lines = new Set<number>()

  for (const item of items) {
    const range = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(item)
    if (!range) return undefined

    const start = Number(range[1])
    const end = range[2] === undefined ? start : Number(range[2])

    if (start < 1 || end < start || end > CODE_META_MAX_LINE) return undefined
    for (let line = start; line <= end; ++line) lines.add(line)
  }

  return [...lines].sort((left, right) => left - right)
}

function unquote(value: string): string {
  const quote = value[0]

  if ((quote === '"' || quote === "'") && value.length >= 2 && value.endsWith(quote)) return value.slice(1, -1)

  return value
}

function isUnterminatedQuote(value: string): boolean {
  const quote = value[0]

  return (quote === '"' || quote === "'") && (value.length < 2 || !value.endsWith(quote))
}

function merge(target: number[], lines: readonly number[]): number[] {
  return [...new Set([...lines, ...target])].sort((left, right) => left - right)
}

/**
 * Parses a fence's meta string. `reports` holds one report per offending
 * token, in order; a caller that renders many blocks reports each distinct
 * message once (the renderer and the linter both do).
 */
export function parseCodeMeta(raw: null | string | undefined): ParsedCodeMeta {
  const meta = createEmptyCodeMeta()
  const reports: CodeMetaReport[] = []
  const reported = new Set<string>()
  const report = (entry: CodeMetaReport) => {
    if (reported.has(entry.message)) return
    reported.add(entry.message)
    reports.push(entry)
  }
  const unknown = (token: string) =>
    report({ code: 'unknown-code-meta', message: getUnknownCodeMetaMessage(token), severity: 'info' })
  const invalid = (token: string) =>
    report({ code: 'invalid-code-meta', message: getInvalidCodeMetaMessage(token), severity: 'info' })
  const unterminated = (token: string) =>
    report({ code: 'invalid-code-meta', message: getUnterminatedCodeMetaMessage(token), severity: 'info' })

  for (const token of tokenizeCodeMeta(raw ?? '')) {
    if (token.startsWith('{')) {
      const lines = parseCodeMetaRange(token)

      if (lines) meta.highlight = merge(meta.highlight, lines)
      else invalid(token)
      continue
    }

    const equals = token.indexOf('=')

    if (equals < 0) {
      if ((CODE_META_FLAGS as readonly string[]).includes(token)) meta[token as (typeof CODE_META_FLAGS)[number]] = true
      else unknown(token)
      continue
    }

    const key = token.slice(0, equals)
    const value = token.slice(equals + 1)

    if (key === 'title') {
      // `title="a b` (no closing quote) would otherwise become a title starting with a quote.
      if (isUnterminatedQuote(value)) {
        unterminated(token)
        continue
      }

      const title = unquote(value).trim()

      if (title) meta.title = title
      else delete meta.title
      continue
    }

    if ((CODE_META_RANGE_KEYS as readonly string[]).includes(key)) {
      const lines = parseCodeMetaRange(value)
      const rangeKey = key as (typeof CODE_META_RANGE_KEYS)[number]

      if (lines) meta[rangeKey] = merge(meta[rangeKey], lines)
      else invalid(token)
      continue
    }

    // An unknown key=value is reported by its key, so a long value does not end up in the message.
    unknown(key)
  }

  return { meta, reports }
}

/** Whether the meta changes anything (an untitled block without meta renders exactly as before). */
export function hasCodeMeta(meta: CodeMeta): boolean {
  return Boolean(
    meta.title ||
      meta.highlight.length ||
      meta.ins.length ||
      meta.del.length ||
      meta.wrap ||
      meta.nolines ||
      meta.terminal,
  )
}

/** What a `terminal` block line is: a command (`$ ` prompt), its `\` continuation, or output. */
export type TerminalLineKind = 'command' | 'continuation' | 'output'

export const TERMINAL_PROMPT = '$ '

/**
 * Classifies the lines of a `terminal` block: a line starting with `$ ` is a
 * command; a command line ending in `\` continues on the next line (which
 * may continue again); every other line is output.
 */
export function classifyTerminalLines(lines: readonly string[]): TerminalLineKind[] {
  const kinds: TerminalLineKind[] = []
  let continues = false

  for (const line of lines) {
    if (continues) kinds.push('continuation')
    else kinds.push(line.startsWith(TERMINAL_PROMPT) ? 'command' : 'output')

    continues = kinds[kinds.length - 1] !== 'output' && /\\\s*$/.test(line)
  }

  return kinds
}

/**
 * hast property of the `<code>` element that carries a fence's meta string
 * from the mdast stage to the highlighter. It never reaches the sanitizer
 * (the highlighter replaces the block), and raw HTML cannot set it: it is in
 * the reserved `data-*` namespace that rehypeTrustBoundary strips.
 */
export const CODE_META_PROPERTY = 'dataPmdCodeMeta'
