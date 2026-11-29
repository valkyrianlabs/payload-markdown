/**
 * Fact-binding syntax (section 6.5 of the reference-docs proposal). The
 * renderer only validates it and carries it into `entries`; it never reads
 * facts. `pmdocs facts` resolves and checks bindings with the rules below,
 * which the directive spec publishes as data.
 */

/** A full fact id: `<source>:<rest>`. */
const FULL_FACT_ID = /^[A-Za-z0-9][\w.-]*:\S(?:.*\S)?$/su
/** A `from` prefix: `<source>:` or `<source>:<prefix>`. */
const FROM_PATTERN = /^[A-Za-z0-9][\w.-]*:(?:\S(?:.*\S)?)?$/su

export const FACT_SOURCE_PATTERN = '[A-Za-z0-9][A-Za-z0-9_.-]*'

export const BOOLEAN_TRUE_VALUES = ['true', 'yes', 'on'] as const
export const BOOLEAN_FALSE_VALUES = ['false', 'no', 'off'] as const

export function isValidFrom(value: string): boolean {
  return FROM_PATTERN.test(value)
}

export function isFullFactId(value: string): boolean {
  return FULL_FACT_ID.test(value)
}

/**
 * Joins a `from` prefix and a relative key: nothing between them when `from`
 * ends with `:`, else the table's tree separator, else a space.
 */
export function joinFactId(from: string, relative: string, separator: string | undefined): string {
  if (from.endsWith(':')) return `${from}${relative}`

  return `${from}${separator ?? ' '}${relative}`
}

/** Removes `<…>` positionals and collapses whitespace (key normalisation). */
export function stripPositionals(text: string): string {
  return text.replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Comma-separated list items, trimmed; empty items are kept so they can be reported. */
export function splitBindingList(value: string): string[] {
  return value.split(',').map((item) => item.trim())
}

/** `keep="row:field, …"`: each item splits at its last `:`. */
export function parseKeepItem(item: string): { field: string; row: string } | undefined {
  const index = item.lastIndexOf(':')
  if (index <= 0 || index === item.length - 1) return undefined

  const row = item.slice(0, index).trim()
  const field = item.slice(index + 1).trim()

  return row && field ? { field, row } : undefined
}

export function parseBindingBoolean(value: string): boolean | undefined {
  const normalized = value.trim().toLowerCase()

  if (normalized === '' || (BOOLEAN_TRUE_VALUES as readonly string[]).includes(normalized)) return true
  if ((BOOLEAN_FALSE_VALUES as readonly string[]).includes(normalized)) return false

  return undefined
}

/**
 * An explicit `fact` that says "do not bind this row": the row is the
 * author's own, so it has no explicit id and no implicit one.
 */
export const UNBOUND_FACT = '-'

export function isUnboundFact(value: string): boolean {
  return value.trim() === UNBOUND_FACT
}

export type FactReference =
  | { error: string; ok: false }
  | { id: string; ok: true; relative: boolean }

/** Resolves an explicit `fact` value (full, or relative to the table's `from`). */
export function resolveFactReference(
  value: string,
  from: string | undefined,
  separator: string | undefined,
): FactReference {
  const trimmed = value.trim()

  if (!trimmed) return { error: 'is empty', ok: false }
  if (trimmed.includes(':')) {
    return isFullFactId(trimmed)
      ? { id: trimmed, ok: true, relative: false }
      : { error: 'must be "<source>:<id>" or an id relative to the table\'s from', ok: false }
  }

  if (!from || !isValidFrom(from))
    return { error: 'is relative but the table has no valid from', ok: false }

  return { id: joinFactId(from, trimmed, separator), ok: true, relative: true }
}

/** Shape of the binding rules in the directive spec (prose and lists, not literal types). */
export type DocsBindingSpec = {
  attributes: Record<string, string>
  comparison: { absent: string; booleans: { false: string[]; true: string[] }; null: string; prose: string; value: string }
  factColumn: string
  id: { full: string; relative: string }
  implicit: string[]
  /** The explicit "not bound" marker. */
  unbound: { marker: string; rule: string }
}

/** The binding grammar and comparison rules, as published in the directive spec. */
export const BINDING_SPEC: DocsBindingSpec = {
  id: {
    full: `^${FACT_SOURCE_PATTERN}:\\S(.*\\S)?$`,
    relative: 'A value without ":" is relative: from + joiner + value.',
  },
  attributes: {
    complete: 'docs-table: a boolean (bare, true/false, yes/no, on/off). Opts in to an error for source rows the table does not list. Requires from.',
    fact: 'entry: an explicit fact id, full ("<source>:<id>") or relative to the table\'s from.',
    from: 'docs-table: "<source>:" or "<source>:<prefix>"; source matches ' + FACT_SOURCE_PATTERN + '. Rows bind implicitly to from + key.',
    keep: 'docs-table: comma-separated "<row key>:<field>" items (split at the last ":"): cells whose authored value wins over the source.',
    omit: 'docs-table: comma-separated row keys deliberately left out of a complete table. Requires from.',
  },
  comparison: {
    absent: 'A field the source does not have is accepted whatever the cell says (it is the author\'s). Absent is not the same as an explicit empty value.',
    booleans: { false: [...BOOLEAN_FALSE_VALUES], true: [...BOOLEAN_TRUE_VALUES] },
    null: 'An explicit null in the source matches a blank cell or one of the kind\'s empty marks.',
    prose: 'Fields the kind marks as prose (summary) are never compared.',
    value:
      'Cells compare by value, not text: the cell\'s plain text with code marks, emphasis markers and backslash escapes removed, character references decoded and whitespace collapsed (the "values" of an entry). Numbers compare numerically when both sides are numbers.',
  },
  factColumn:
    'A table column headed "fact" (case-insensitive) holds explicit ids, full or relative to from. It is never rendered; a blank fact cell leaves the row to implicit binding.',
  implicit: [
    'A row of a table with from binds to from + joiner + key unless it has an explicit fact. Synthetic tree parents (rows the table creates for a tree but does not write) are never bound.',
    'joiner is "" when from ends with ":", else the table\'s tree separator when it has one, else a single space.',
    'key is the row\'s path with "<…>" positionals removed from each segment and whitespace collapsed, joined with the tree separator (or a space).',
    'Bindings are optional at every level: a table without from is not bound, a bound table may hold rows without a fact, and a bound row may have blank cells.',
    'Rows of one table without an explicit fact that share a key (for example "set <a>" and "set <b>") are duplicate-key; an explicit fact on one of them resolves it.',
  ],
  unbound: {
    marker: UNBOUND_FACT,
    rule: 'A fact cell or fact attribute whose value is exactly "-" marks a row the author adds on purpose: it has no explicit id and no implicit id, is never duplicate-key and never invalid-binding, and pmdocs facts neither reports it as unknown-fact nor counts it for complete.',
  },
}
