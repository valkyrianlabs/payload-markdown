/**
 * CLI synopsis grammar of `::usage` and ```` ```usage ```` fences.
 *
 * One pure module shared by the renderer, the editor linter and (ported) the
 * skills' Python checker. A synopsis is read as:
 *
 * - the command path: the leading bare words (`orbit remote add`);
 * - options: `--flag`, `-f` (`--flag=value` splits at the `=`);
 * - option values: the word, placeholder or `a|b|c` chain right after an
 *   option (after one space or its `=`);
 * - positionals: `<name>` anywhere else; other bare words are literal
 *   arguments;
 * - optional groups `[…]` (nestable), a standalone `|` between
 *   alternatives, and repetition `...` (attached, `<file>...`, or alone).
 *
 * Whitespace runs collapse to one space. The rendered text is exactly that
 * normalised synopsis. A `[`, `]` or `<` that does not balance makes the
 * synopsis unbalanced: it renders as plain code (`usage-unbalanced`).
 */

export type UsagePieceKind = 'arg' | 'command' | 'option' | 'repeat' | 'sep' | 'text' | 'value'

export type UsagePiece =
  | { children: UsagePiece[]; kind: 'group' }
  | { kind: UsagePieceKind; text: string }

export type UsageSynopsis =
  | { balanced: false; text: string }
  | { balanced: true; pieces: UsagePiece[]; text: string }

export const USAGE_DIAGNOSTIC_CODES = ['usage-empty', 'usage-unbalanced'] as const

export type UsageReport = { code: (typeof USAGE_DIAGNOSTIC_CODES)[number]; message: string }

export const USAGE_EMPTY_MESSAGE =
  'Usage block has no synopsis. Write it as ::usage[command <arg> [--option <value>]] or in a usage fence.'
export const USAGE_UNBALANCED_MESSAGE =
  'Usage synopsis has an unbalanced "[", "]" or "<"; it renders as plain code.'

type Lexeme = { text: string; type: 'close' | 'ellipsis' | 'open' | 'pipe' | 'placeholder' | 'space' | 'word' }

/** ASCII punctuation: what a CommonMark backslash escape can make literal. */
const PUNCTUATION = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'

function isEscapable(char: string | undefined): boolean {
  return Boolean(char) && PUNCTUATION.includes(char!)
}

/** Collapses whitespace runs to one space and trims; backslash escapes are kept for the lexer. */
export function normalizeUsageSource(source: string): string {
  return source.replace(/\s+/g, ' ').trim()
}

/**
 * Splits a synopsis into lexemes. With `escapes` (directive labels, which
 * are inline Markdown) `\x` is the literal punctuation character `x` and
 * never structure; fences are literal text.
 */
function lex(source: string, escapes: boolean): Lexeme[] | undefined {
  const lexemes: Lexeme[] = []
  let word = ''

  const flushWord = () => {
    if (!word) return

    // A trailing `...` is repetition, not part of the word.
    const match = /^(.*?)\.\.\.$/.exec(word)

    if (match && match[1]) lexemes.push({ type: 'word', text: match[1] }, { type: 'ellipsis', text: '...' })
    else lexemes.push({ type: word === '...' ? 'ellipsis' : 'word', text: word })

    word = ''
  }

  for (let index = 0; index < source.length; ++index) {
    const char = source[index]

    if (escapes && char === '\\' && isEscapable(source[index + 1])) {
      word += source[index + 1]
      index += 1
      continue
    }

    if (char === ' ') {
      flushWord()
      lexemes.push({ type: 'space', text: ' ' })
      continue
    }

    if (char === '[' || char === ']' || char === '|') {
      flushWord()
      lexemes.push({ type: char === '[' ? 'open' : char === ']' ? 'close' : 'pipe', text: char })
      continue
    }

    if (char === '<') {
      const end = source.indexOf('>', index + 1)
      if (end < 0) return undefined

      flushWord()
      lexemes.push({ type: 'placeholder', text: source.slice(index, end + 1) })
      index = end
      continue
    }

    word += char
  }

  flushWord()

  return lexemes
}

type Group = { children: Array<Group | Lexeme>; type: 'group' }

function nest(lexemes: Lexeme[]): Group | undefined {
  const root: Group = { type: 'group', children: [] }
  const stack: Group[] = [root]

  for (const lexeme of lexemes) {
    const top = stack[stack.length - 1]

    if (lexeme.type === 'open') {
      const group: Group = { type: 'group', children: [] }
      top.children.push(group)
      stack.push(group)
    } else if (lexeme.type === 'close') {
      if (stack.length === 1) return undefined
      stack.pop()
    } else top.children.push(lexeme)
  }

  return stack.length === 1 ? root : undefined
}

const OPTION_PATTERN = /^--?[^-\s]/

function isOption(text: string): boolean {
  return OPTION_PATTERN.test(text)
}

type Item = Group | Lexeme

function isLexeme(item: Item | undefined, type?: Lexeme['type']): item is Lexeme {
  return Boolean(item && item.type !== 'group' && (!type || item.type === type))
}

/**
 * The value chain starting at `index`: words, placeholders and `|` with no
 * space between them. Returns the index after it (`index` when there is none).
 */
function readValueChain(items: Item[], index: number): number {
  let end = index

  while (end < items.length) {
    const item = items[end]

    if (isLexeme(item, 'word') || isLexeme(item, 'placeholder')) {
      // A word that is itself an option is not a value.
      if (isLexeme(item, 'word') && isOption(item.text)) break
      end += 1
      continue
    }

    if (isLexeme(item, 'pipe') && end > index && end + 1 < items.length) {
      const next = items[end + 1]
      if (isLexeme(next, 'word') || isLexeme(next, 'placeholder')) {
        end += 1
        continue
      }
    }

    break
  }

  return end
}

function text(items: Item[], from: number, to: number): string {
  return items
    .slice(from, to)
    .map((item) => (isLexeme(item) ? item.text : ''))
    .join('')
}

function classify(group: Group, top: boolean): UsagePiece[] {
  const items = group.children
  const pieces: UsagePiece[] = []
  let commandPhase = top

  const push = (kind: UsagePieceKind, value: string) => {
    const last = pieces[pieces.length - 1]

    // Command words and the spaces between them are one span.
    if (kind === 'command' && last && 'text' in last && last.kind === 'command') last.text += value
    else pieces.push({ kind, text: value })
  }

  for (let index = 0; index < items.length; ++index) {
    const item = items[index]

    if (!isLexeme(item)) {
      commandPhase = false
      pieces.push({ children: classify(item, false), kind: 'group' })
      continue
    }

    if (item.type === 'space') {
      const next = items[index + 1]
      // A space inside the command path belongs to it.
      if (commandPhase && isLexeme(next, 'word') && !isOption(next.text)) push('command', ' ')
      else pieces.push({ kind: 'text', text: ' ' })
      continue
    }

    if (item.type === 'pipe') {
      pieces.push({ kind: 'sep', text: '|' })
      continue
    }

    if (item.type === 'ellipsis') {
      commandPhase = false
      pieces.push({ kind: 'repeat', text: '...' })
      continue
    }

    if (item.type === 'placeholder') {
      commandPhase = false
      pieces.push({ kind: 'arg', text: item.text })
      continue
    }

    // A word.
    if (isOption(item.text)) {
      commandPhase = false

      const equals = item.text.indexOf('=')

      if (equals > 0) {
        pieces.push({ kind: 'option', text: item.text.slice(0, equals) }, { kind: 'text', text: '=' })

        const rest = item.text.slice(equals + 1)
        // `--format=json`, or `--format=` followed by `<placeholder>` / `a|b`.
        const chainStart = index + 1
        const chainEnd = readValueChain(items, chainStart)
        const value = rest + text(items, chainStart, chainEnd)

        if (value) pieces.push({ kind: 'value', text: value })
        index = chainEnd - 1
        continue
      }

      pieces.push({ kind: 'option', text: item.text })

      // `--mode <value>` / `--mode a|b`: one space, then the value chain.
      if (isLexeme(items[index + 1], 'space')) {
        const chainEnd = readValueChain(items, index + 2)

        if (chainEnd > index + 2) {
          pieces.push({ kind: 'text', text: ' ' }, { kind: 'value', text: text(items, index + 2, chainEnd) })
          index = chainEnd - 1
        }
      }
      continue
    }

    if (commandPhase) {
      push('command', item.text)
      continue
    }

    pieces.push({ kind: 'arg', text: item.text })
  }

  return pieces
}

/** Text of the pieces (equals the normalised synopsis, escapes decoded). */
export function usagePiecesToText(pieces: readonly UsagePiece[]): string {
  return pieces.map((piece) => (piece.kind === 'group' ? `[${usagePiecesToText(piece.children)}]` : piece.text)).join('')
}

/** Display text of a synopsis that does not parse: whitespace collapsed, escapes decoded. */
function plainText(source: string, escapes: boolean): string {
  if (!escapes) return source

  let text = ''

  for (let index = 0; index < source.length; ++index) {
    if (source[index] === '\\' && isEscapable(source[index + 1])) index += 1
    text += source[index]
  }

  return text
}

/**
 * Parses one synopsis. `escapes`: the source is a directive label (inline
 * Markdown backslash escapes are decoded and make the character literal).
 */
export function parseUsageSynopsis(source: string, escapes = false): UsageSynopsis {
  const normalized = normalizeUsageSource(source)
  const lexemes = lex(normalized, escapes)
  const root = lexemes ? nest(lexemes) : undefined

  if (!root) return { balanced: false, text: plainText(normalized, escapes) }

  const pieces = classify(root, true)

  return { balanced: true, pieces, text: usagePiecesToText(pieces) }
}

/**
 * The synopses of a ```` ```usage ```` fence: blank lines separate synopses,
 * newlines inside one are whitespace.
 */
export function splitUsageFence(value: string): string[] {
  return value
    .split(/\r?\n[\t ]*(?:\r?\n[\t ]*)+/)
    .map((part) => normalizeUsageSource(part))
    .filter(Boolean)
}

/** Diagnostics of a usage block's synopses (shared by the renderer and the linter). */
export function getUsageReports(synopses: readonly UsageSynopsis[]): UsageReport[] {
  if (synopses.length === 0) return [{ code: 'usage-empty', message: USAGE_EMPTY_MESSAGE }]

  return synopses.some((synopsis) => !synopsis.balanced)
    ? [{ code: 'usage-unbalanced', message: USAGE_UNBALANCED_MESSAGE }]
    : []
}
