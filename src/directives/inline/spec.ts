import { BINDING_SPEC } from '../docs/binding.js'
import { REF_SPEC_RULES } from './refs.js'
import { INLINE_DIAGNOSTIC_CODES, INLINE_INFO_CODES, INLINE_ROLE_DEFINITIONS } from './roles.js'

/** The inline directive form as published in the spec (`inline`). */
export type DirectiveSpecInline = {
  diagnostics: { codes: string[]; info: string[] }
  fact: { defaultField: string; field: string; id: string; rules: string[] }
  form: string
  output: string[]
  recognition: string[]
  ref: string[]
  roles: Array<{
    attributes: string[]
    description: string
    /** `required`: empty-inline-label; `optional`: allowed; `blank`: blank-fact (info). */
    emptyLabel: string
    label: string
    name: string
  }>
}

export const FACT_FIELD_PATTERN = '^[A-Za-z0-9][A-Za-z0-9_.-]*$'

/**
 * Recognition rules, written so a line-oriented implementation (the native
 * pmdocs tool, the skills' checker) can follow them on raw source lines.
 */
const RECOGNITION = [
  'Form: ":" + a role name + "[" + label + "]", optionally followed directly by "{" + attributes + "}". Only the role names in roles are recognised; any other ":word[" is prose and is never reported.',
  'Where: prose only (paragraphs, headings, table cells, list items, blockquotes, footnote definitions, emphasis and link text). Never in fenced or indented code blocks, code spans, raw HTML (HTML blocks, tags, comments), autolinks (<url> and bare http://, https:// and www. URLs), link destinations and titles, image alt text, link reference definitions, or directive marker lines.',
  'A directive marker line is a source line whose content, after whitespace and any list or blockquote prefixes (>, -, +, *, 1., 1)), starts with "::" (block directive markers with their [labels] and attributes), and each further line of a block marker\'s multi-line {…} block.',
  'Boundary: the source character before ":" is not a letter, digit, "_" or ":"; the start of a line (after any list or blockquote prefix, which ends in a space or ">") is a boundary. a:kbd[x], 10:30[1], C::ns[x] and key:value[0] are prose.',
  'Literal: ":", the name and "[" are written as such in the source. A ":" preceded by an odd number of backslashes is escaped (\\:kbd[x] is prose); a character reference (&#58;, &colon;, &#91;) is prose; "\\[" after the name is prose.',
  'Label: from "[" to the matching "]". Unescaped "[" and "]" balance; brackets in code spans and raw HTML, and escaped brackets (\\[, \\]), do not count. The label may hold inline Markdown and soft line breaks, but it never leaves its paragraph, heading or table cell (in a pipe table each cell, split at unescaped "|", is separate) and never runs onto a directive marker line. A label that does not close is malformed-inline-directive; the text stays as written.',
  'The closing "]" must not be inside other inline markup of the label (emphasis, strikethrough, link text): the renderer reports malformed-inline-directive for that. A label whose "[…]" Markdown reads as link text (":ref[x](url)", or "[x]" naming a link reference definition) is a link, not a directive.',
  'Attributes: "{" directly after "]" opens a block read from the raw source with the block directives\' attribute grammar (key="value", key=\'value\', key=value, bare keys, #id, .class; a backslash escapes inside quotes; braces nest outside quotes; quoted values decode backslash escapes and character references). It must close on the same line and inside the same paragraph or cell, else malformed-inline-directive. It may cover other inline Markdown (a code span or <placeholder> in a quoted value), and nothing inside it is scanned.',
  'Any other text after "]" is ordinary text: ":kbd[x] {y}" (with a space) has no attributes.',
  'Empty labels: kbd, since and ref need one (empty-inline-label; the text stays as written); deprecated may be empty; an empty fact is blank-fact (info). Attributes a role does not declare are unknown-inline-attribute (warning); the directive still renders.',
  'Roles nest inside labels (:ref[:kbd[x]]) and are scanned left to right, outer before inner.',
  'Line-based implementations scan each line with these rules. A label that does not close on its line may continue on the next line of its paragraph: when the paragraph ends there (a blank line or the end of the document) or the label is in a table cell, it is malformed-inline-directive; otherwise a line-based checker skips it.',
]

const OUTPUT = [
  'kbd: <kbd class="vl-md-kbd"> with one <kbd> per key and a literal "+" between keys.',
  'since: <span class="vl-md-version vl-md-since" data-since="<version>">Since <version></span>. deprecated: <span class="vl-md-version vl-md-deprecated" data-deprecated="<version>">Deprecated in <version></span>, or "Deprecated" when the label is empty.',
  'since, deprecated inside an entry (a docs-table row with its cells and detail, an :::entry body, a standalone :::entry) that does not state the field (absent or blank): the first one sets entries[].fields[since|deprecated] (the label as written) and values (its plain text); a bare :deprecated[] gives "true" for both.',
  'ref: see ref. fact: the label exactly as written, with no element and no trace of the binding.',
  'Plain text: wherever text is derived from Markdown (heading text and ids, the TOC, entry names, comparable cell values, the render result\'s text), an inline directive contributes its label\'s plain text. Fields as authored (raw cells) keep the directive as written.',
]

export function describeInlineDirectives(): DirectiveSpecInline {
  return {
    diagnostics: { codes: [...INLINE_DIAGNOSTIC_CODES], info: [...INLINE_INFO_CODES] },
    fact: {
      id: BINDING_SPEC.id.full,
      defaultField: 'value',
      field: FACT_FIELD_PATTERN,
      rules: [
        'id is required and must be a full fact id (<source>:<id>, the pattern in id); field is optional, a field name matching field, and defaults to value. Violations are invalid-binding (warning).',
        'The label is the value as written. Its comparable value is its plain text with code marks, emphasis markers and escapes removed, references decoded and whitespace collapsed, exactly as for a docs-table cell; a :fact inside a cell makes the cell compare as its label.',
        'An empty label is blank-fact (info): pmdocs facts fill writes the value.',
        'The renderer validates the syntax only and never reads facts; pmdocs facts check compares the value with the source.',
      ],
    },
    form: ':name[label]{attributes}',
    output: OUTPUT,
    recognition: RECOGNITION,
    ref: REF_SPEC_RULES,
    roles: INLINE_ROLE_DEFINITIONS.map((role) => ({
      name: role.name,
      attributes: [...role.attributes],
      description: role.description,
      emptyLabel: role.emptyLabel,
      label: role.label,
    })),
  }
}
