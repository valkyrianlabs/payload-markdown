/**
 * Inline roles: the `:name[label]{attributes}` form, for things that live
 * inside sentences and table cells. They have their own small registry,
 * separate from the block directives (`registry.ts`), so block directive
 * names, the spec's `directives` list and the editor's block completions do
 * not change when a role is added. A role is recognised only when its name
 * is registered here; any other `:word[` is prose.
 */

export type InlineRoleDefinition = {
  /** Attribute names, in suggestion order ("Did you mean …?" prefers earlier names). */
  attributes: readonly string[]
  description: string
  editor: { detail: string; snippet: string }
  /**
   * What an empty label means: `required` reports empty-inline-label and
   * renders the source as text; `optional` is fine; `blank` is a value still
   * to be written (blank-fact, info).
   */
  emptyLabel: 'blank' | 'optional' | 'required'
  /** What the `[label]` holds, for the spec and the docs. */
  label: string
  name: string
}

export const INLINE_ROLE_DEFINITIONS = [
  {
    name: 'kbd',
    attributes: [],
    description: 'Key caps: one key per +-separated part of the label.',
    editor: { detail: 'Keyboard keys', snippet: ':kbd[${Ctrl+C}]${}' },
    emptyLabel: 'required',
    label:
      'The keys, separated by "+" (whitespace around a key is ignored). A "+" at the start of the label or right after a separator is the plus key itself: Ctrl++ is Ctrl and +.',
  },
  {
    name: 'since',
    attributes: [],
    description: 'Version badge: "Since <version>". Inside an entry it also sets the entry\'s since field.',
    editor: { detail: 'Version it was added in', snippet: ':since[${1.0}]${}' },
    emptyLabel: 'required',
    label: 'The version, as plain text.',
  },
  {
    name: 'deprecated',
    attributes: [],
    description: 'Deprecation badge: "Deprecated in <version>", or "Deprecated" with an empty label. Inside an entry it also sets the entry\'s deprecated field.',
    editor: { detail: 'Deprecation badge', snippet: ':deprecated[${1.0}]${}' },
    emptyLabel: 'optional',
    label: 'The version it was deprecated in, or empty.',
  },
  {
    name: 'ref',
    attributes: ['to'],
    description: 'A link to a reference entry (docs-table row or :::entry) or heading, with the entry\'s summary as its title.',
    editor: { detail: 'Link to a reference entry', snippet: ':ref[${name}]${}' },
    emptyLabel: 'required',
    label: 'The link text; also the target when to is not given.',
  },
  {
    name: 'fact',
    attributes: ['id', 'field'],
    description:
      'A value bound to a fact: the label renders exactly as written (no element, no id in the HTML); pmdocs facts check compares it with the source.',
    editor: { detail: 'Value bound to a fact', snippet: ':fact[${value}]{id="${source:id}"}${}' },
    emptyLabel: 'blank',
    label: 'The value as written (inline Markdown). Empty is a blank to be filled by pmdocs facts fill.',
  },
] as const satisfies readonly InlineRoleDefinition[]

export type InlineRoleName = (typeof INLINE_ROLE_DEFINITIONS)[number]['name']

const rolesByName = new Map<string, InlineRoleDefinition>(INLINE_ROLE_DEFINITIONS.map((role) => [role.name, role]))

export function getInlineRole(name: string): InlineRoleDefinition | undefined {
  return rolesByName.get(name)
}

export const INLINE_ROLE_NAMES: readonly InlineRoleName[] = INLINE_ROLE_DEFINITIONS.map((role) => role.name)

/** Diagnostic codes of the inline form, in the order the spec lists them. */
export const INLINE_DIAGNOSTIC_CODES = [
  'malformed-inline-directive',
  'unknown-inline-attribute',
  'empty-inline-label',
  'invalid-binding',
  'blank-fact',
  'unresolved-ref',
  'ambiguous-ref',
  'ref-resolve-failed',
] as const

export type InlineDiagnosticCode = (typeof INLINE_DIAGNOSTIC_CODES)[number]

/** Codes reported with `info` severity. */
export const INLINE_INFO_CODES: readonly InlineDiagnosticCode[] = ['blank-fact', 'ambiguous-ref']
