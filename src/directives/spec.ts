import type { MarkdownDirectivesConfig, MarkdownDocsConfig } from '../types/core.js'
import type { DocsBindingSpec } from './docs/binding.js'
import type { DirectiveSpecInline } from './inline/spec.js'
import type { DirectiveThemeGroupName } from './themes.js'
import type { LayoutDirectiveDefinition } from './types.js'

import { INDEX_DIAGNOSTIC_CODES, INDEX_SORTS, INDEX_SPEC_RULES } from './definitions/pageIndex.js'
import { RELATED_DIAGNOSTIC_CODES, RELATED_SPEC_RULES } from './definitions/related.js'
import { slugTabValue } from './definitions/tab.js'
import { INVALID_TABS_SYNC_CODE, TABS_SYNC_SPEC_RULES } from './definitions/tabs.js'
import { BINDING_SPEC } from './docs/binding.js'
import { describeDocsKinds, DOCS_FIELD_RENDERS, GENERIC_DOCS_KIND } from './docs/kinds.js'
import { DOCS_DIAGNOSTIC_CODES, ENTRY_RESERVED_ATTRIBUTES } from './docs/model.js'
import { slugifyHeading } from './headingAnchors.js'
import { describeInlineDirectives } from './inline/spec.js'
import { resolveDirectivePresets } from './presets.js'
import { layoutDirectiveRegistry } from './registry.js'
import {
  SHIELDS_BADGE_ORIGIN,
  SHIELDS_BADGE_QUERY_ATTRIBUTES,
  SHIELDS_BADGE_REQUIRED_ATTRIBUTES,
  SHIELDS_BADGE_TARGETS,
} from './shields.js'
import { DEFAULT_DIRECTIVE_THEMES, getDirectiveFallbackThemeName } from './themes.js'

/**
 * Version of the spec's JSON shape. Bump it on incompatible shape changes;
 * adding directives, attributes or values does not change it.
 */
export const DIRECTIVE_SPEC_VERSION = 1

export type DirectiveAttributeType = 'boolean' | 'enum' | 'number' | 'string' | 'url'

export type DirectiveSpecAttribute = {
  default?: string
  /**
   * Value format hint for `string` attributes. `icon`: one `@pack/name` icon
   * ref, or a comma-separated list where each entry may add `palette=<name>`.
   * `palette`: a palette name (built-in, configured, or managed in the admin).
   * `kind`: a reference-table kind (`docsTable.kinds`).
   */
  format?: 'icon' | 'kind' | 'palette'
  max?: number
  min?: number
  name: string
  /** Theme group whose names are valid (built-in themes plus configured ones). */
  themeGroup?: DirectiveThemeGroupName
  type: DirectiveAttributeType
  /** Allowed values of `enum` attributes; the literals of `boolean` attributes. */
  values?: string[]
}

export type DirectiveSpecDirective = {
  attributes: DirectiveSpecAttribute[]
  /** Close-label text the editor shows after a generic `:::` closer. */
  closeLabel?: string
  /** Markers that close this directive; empty for leaf directives. */
  closeMarkers: string[]
  description?: string
  /**
   * Every form the directive has, when it has more than one. `kind`, `open`
   * and `closeMarkers` above describe the primary (container) form.
   */
  forms?: Array<'container' | 'leaf'>
  /** The primary form. A directive with both forms is listed once, as `container`. */
  kind: 'container' | 'leaf'
  /** Attribute that `[label]` stands for, if any. */
  labelAttribute?: string
  /**
   * The leaf form of a directive whose primary form is a container: `open`
   * is its marker, and `wraps` names the block it applies to (the next block
   * of that mdast type, with or without a blank line between; otherwise it is
   * reported and rendered as text).
   */
  leaf?: { open: string; wraps?: string }
  name: string
  /** Opening marker: `:::name` (container) or `::name` (leaf). */
  open: string
  /** Attributes other than the listed ones are accepted (as data) and never reported. */
  openAttributes?: boolean
  supportsAttributes: boolean
}

export type DirectiveSpecDocsKindField = {
  aliases?: string[]
  inline?: boolean
  label: string
  prose: boolean
  render: string
}

export type DirectiveSpecDocsKind = {
  columns?: string[]
  description?: string
  empty: string[]
  entry: string
  /** Row kinds by name: the first rule whose prefix the name starts with (plain string comparison). */
  entryKinds?: Array<{ kind: string; prefix: string }>
  fields: Record<string, DirectiveSpecDocsKindField>
  layout: string
  tree?: string
}

/** Reference documentation: kinds, the entry model, ids, bindings and diagnostics. */
export type DirectiveSpecDocsTable = {
  bindings: DocsBindingSpec
  defaultKind: string
  diagnostics: string[]
  entry: { reservedAttributes: string[] }
  fieldRenders: string[]
  ids: string[]
  kinds: Record<string, DirectiveSpecDocsKind>
  output: string[]
  rows: string[]
}

export type DirectiveSpec = {
  badges: {
    intervals: string[]
    origin: string
    queryAttributes: string[]
    requiredAttributes: Record<string, string[]>
    styles: string[]
    targets: Record<string, string[]>
    types: string[]
  }
  closeMarkers: Array<{ closes: 'grid' | 'innermost' | 'section'; marker: string }>
  constraints: string[]
  directives: DirectiveSpecDirective[]
  docsTable: DirectiveSpecDocsTable
  headings: { examples: Array<[string, string]>; slug: string[] }
  /** Page-scope `:::index`: how entries are selected, sorted, grouped and rendered. */
  index: { diagnostics: string[]; rules: string[]; sorts: string[] }
  /** The inline form `:name[label]{attributes}`: roles, recognition rules, `:ref` matching, `:fact`. */
  inline: DirectiveSpecInline
  /** How to read this file across versions (readers must ignore what they do not know). */
  notes: string[]
  package: string
  /** Short directive names (`directives.presets`); empty in the published file. */
  presets: Record<string, { attributes: Record<string, string>; use: string }>
  /** `:::related`: how a list of links becomes cards, and the `resolve.page` lookup. */
  related: { diagnostics: string[]; rules: string[] }
  specVersion: number
  tabs: {
    examples: Array<{ index: number; raw: string; value: string }>
    /** `sync="key"`: tab sets that switch together. */
    sync: { diagnostics: string[]; rules: string[] }
    value: string[]
  }
  themes: Record<string, { builtIn: string[]; fallback: string }>
}

function isBooleanValues(values: readonly string[] | undefined): boolean {
  return Boolean(values && values.length === 2 && values.includes('true') && values.includes('false'))
}

/**
 * An attribute's spec entry, from the definition alone: `themeAttributes`
 * (theme names), `attributeTypes` (declared types), `attributeValues` (enums,
 * or booleans when the values are exactly true/false), else a string.
 */
function describeAttribute(
  definition: LayoutDirectiveDefinition,
  name: string,
): DirectiveSpecAttribute {
  const declared = definition.attributeTypes?.[name]
  const values =
    definition.attributeValues?.[name] ?? (declared?.type === 'enum' ? declared.values : undefined)
  const themeGroup = definition.themeAttributes?.[name]
  const defaultValue = definition.defaultAttributes?.[name]
  const base = {
    name,
    ...(defaultValue !== undefined ? { default: defaultValue } : {}),
  }

  if (themeGroup) return { ...base, type: 'string', themeGroup }
  if (declared?.type === 'url') return { ...base, type: 'url' }
  if (declared?.type === 'boolean' || isBooleanValues(values))
    return { ...base, type: 'boolean', values: ['true', 'false'] }
  if (declared?.type === 'number')
    return {
      ...base,
      ...(declared.max !== undefined ? { max: declared.max } : {}),
      ...(declared.min !== undefined ? { min: declared.min } : {}),
      type: 'number',
    }
  if (values) return { ...base, type: 'enum', values: [...values] }
  if (declared?.type === 'icon') return { ...base, type: 'string', format: 'icon' }
  if (declared?.type === 'docsKind') return { ...base, type: 'string', format: 'kind' }
  if (declared?.type === 'palette') return { ...base, type: 'string', format: 'palette' }

  return { ...base, type: 'string' }
}

function describeDirective(definition: LayoutDirectiveDefinition): DirectiveSpecDirective {
  const container = Boolean(definition.container)
  const labelAttribute = definition.container?.labelAttribute
  const leaf = definition.leaf
  const dual = container && Boolean(leaf)

  return {
    name: definition.name,
    attributes: [...(definition.allowedAttributes ?? [])]
      .sort()
      .map((name) => describeAttribute(definition, name)),
    ...(container ? { closeLabel: layoutDirectiveRegistry.getCloseLabel(definition.name) } : {}),
    closeMarkers: [...layoutDirectiveRegistry.getCloseMarkers(definition)],
    ...(definition.description ? { description: definition.description } : {}),
    ...(dual ? { forms: ['container', 'leaf'] as Array<'container' | 'leaf'> } : {}),
    kind: container ? 'container' : 'leaf',
    ...(labelAttribute ? { labelAttribute } : {}),
    ...(dual && leaf ? { leaf: { open: `::${definition.name}`, ...('wraps' in leaf ? { wraps: leaf.wraps } : {}) } } : {}),
    open: layoutDirectiveRegistry.getOpenMarker(definition),
    ...(definition.openAttributes ? { openAttributes: true } : {}),
    supportsAttributes: Boolean(definition.supportsAttributes),
  }
}

const DOCS_ROWS = [
  'A docs-table holds at most one pipe table and any number of :::entry blocks, in any order. Other Markdown is not a row: what comes before the first row source renders above the table, the rest below. Further pipe tables render as plain tables (docs-table-multiple-tables).',
  '::docs-table[Caption]{…} directly above a pipe table (with or without a blank line between) is the container form around that table. Not followed by a table it is docs-table-no-table and renders as text.',
  'A table row is an entry: the first column is its name, the other headers map to fields through the kind\'s aliases (case-insensitive), else the header\'s slug. A column headed "fact" is the explicit binding and is never rendered. Rows whose cells are all blank are skipped; cells beyond the header are ignored.',
  'An entry\'s first paragraph is its summary; the rest of its body is its detail. Attributes other than the reserved ones are fields; code and type fields are literal text, others inline Markdown.',
  'Names compare as plain text (code marks stripped) with whitespace collapsed. An :::entry whose path equals a row\'s path joins it: its attributes add fields, its body becomes the detail (its first paragraph is the summary only when the row\'s summary is blank or missing). A field stated in both with different values is entry-field-conflict; the cell is rendered.',
  'tree="<sep>" splits names into a path and creates missing parents (synthetic rows). Nested :::entry blocks are child rows; a nested entry\'s path is its parent\'s path plus its own split name. Both combine.',
  'The same path twice in one table is duplicate-entry; both render, joins and links use the first.',
  'Column order: columns="a,b" (name always first; unknown keys are unknown-column), else the table\'s headers as authored, else (entries only) the kind\'s default columns that some entry fills.',
  'expand="all|none|N" governs child rows only: in layout tree, rows deeper than N are rendered hidden (none = 0); the default is all. details="closed|open" sets whether detail rows start collapsed (closed, the default) or expanded; open (bare or true) or open="false" on an :::entry overrides it for that row. Hidden rows are shown when scripting is unavailable and when printing; with scripting, the client component (MarkdownRendererClient) and the stylesheet are needed to toggle them, as for tabs. details="open" with the default expand gives fully static output.',
  'A type field splits into alternatives at every "|" (a type cannot hold a literal "|"); blank alternatives are dropped.',
  'A summary="…" attribute on an :::entry (inline Markdown) is its summary when its body does not start with a paragraph.',
  'Paths deeper than 16 levels are cut: segments past the 15th are joined (with the tree separator, else a space) into the 16th, so the row attaches under its deepest allowed ancestor; docs-table-too-deep is reported once per table.',
  'In a name cell, inline HTML shaped like a placeholder (<word> or <word-word>) is literal text, as in an :::entry label, so "set <remote>" names the same row in both forms.',
  'An :::entry directly inside a docs-table whose pipe table has rows, matching none of them, is still added as a new row and reported as entry-unmatched (info). An entry attribute one edit away from kind, fact, open, theme or palette that the kind does not know as a field is entry-attribute-typo (info). Info diagnostics never fail a strict check.',
  'An :::entry outside a docs-table is a reference block of its own; one with child entries is entry-outside-table-with-children (they render as separate blocks).',
]

const DOCS_IDS = [
  'A row id is slug(prefix) + "-" + slug(path joined by spaces); prefix is the table\'s #id, else its caption; without either the id is slug(path). A path with no ASCII letters or digits slugs to "entry".',
  'slug: lowercase; remove quotes; replace runs of characters other than a-z and 0-9 with "-"; trim "-".',
  'Ids are made unique per render like heading ids (-1, -2, … on collision, ids already in the document are taken). #id on an :::entry overrides its id; ids never depend on row position or on fact.',
  '#id on a docs-table or an :::entry is slugged like generated ids and must start with a letter ("id-" is put in front otherwise); when the authored value had to change, invalid-id is reported. A value with no letters or digits is ignored (invalid-id).',
  'A row with a detail has a detail row with id "<row id>--detail" and a row header with id "<row id>--name"; in layout list, a block with children has a children container "<row id>--children". Rows without a detail (or without children) reserve no companion ids.',
]

const DOCS_OUTPUT = [
  'renderMarkdownDocument returns entries: tables in the order they start in the source, each table\'s rows in tree order; standalone entries at their marker.',
  'Each entry: id, name, path, depth, kind, key, fields (as authored; blank is "", absent fields are left out), values (comparable values of fields), summary (as authored), fact (explicit binding, resolved against from), parent, line, synthetic, table { caption, id, kind, from }.',
]

function describePresets(directives: MarkdownDirectivesConfig | undefined): DirectiveSpec['presets'] {
  const resolved = resolveDirectivePresets(directives, layoutDirectiveRegistry.isSupportedDirectiveName)

  return Object.fromEntries(
    [...resolved.keys()].sort().map((name) => {
      const preset = directives!.presets![name]

      return [
        name,
        {
          attributes: Object.fromEntries(
            Object.entries(preset.attributes ?? {}).map(([key, value]) => [key, String(value)]),
          ),
          use: preset.use,
        },
      ]
    }),
  )
}

function describeDocsTable(docs: MarkdownDocsConfig | undefined): DirectiveSpecDocsTable {
  return {
    bindings: BINDING_SPEC,
    defaultKind: GENERIC_DOCS_KIND,
    diagnostics: [...DOCS_DIAGNOSTIC_CODES],
    entry: { reservedAttributes: [...ENTRY_RESERVED_ATTRIBUTES] },
    fieldRenders: [...DOCS_FIELD_RENDERS],
    ids: DOCS_IDS,
    kinds: describeDocsKinds(docs),
    output: DOCS_OUTPUT,
    rows: DOCS_ROWS,
  }
}

/** Site settings the spec can include (`docs.kinds`, `directives.presets`). */
export type DirectiveSpecOptions = {
  directives?: MarkdownDirectivesConfig
  docs?: MarkdownDocsConfig
}

const CLOSES = {
  close: 'innermost',
  closeGrid: 'grid',
  closeSection: 'section',
} as const

const CONSTRAINTS = [
  'Directive markers are recognised only at the start of a line of a top-level paragraph. Markers inside lists, blockquotes, tables or footnotes render as text and are reported.',
  'Exception: a source line that starts at column 0 with a valid container marker (:::, :::name…, :::endcol, :::end, :::endsection, or a preset) and that Markdown would read as a body row of a top-level table, or as a lazy continuation line of a paragraph in a top-level list or blockquote, ends that table, list or blockquote and is a directive line; the rest of the document is read as if a blank line preceded it. A marker inside a cell (| ::: |), indented under a list item, after > in a blockquote, or in code is unchanged.',
  'The marker must start the source line as plain text: inline code, emphasis, links, a backslash escape (\\:::) or a character reference never open a directive.',
  'Container syntax is :::name[label]{attributes}; leaf syntax is ::name[label]{attributes} on its own line.',
  'Attributes are written inside {…} as key="value", key=value, bare boolean keys, #id or .class; the block may span lines until the closing }.',
  'Unbraced key=value attributes after the marker are accepted for compatibility; any other text after a container marker is reported and the line renders as text.',
  'Quoted attribute values are literal except for CommonMark backslash escapes and character references, which are decoded.',
  'A generic ::: closes the innermost open container; :::endcol closes the nearest grid (2col, 3col); :::end and :::endsection close the nearest section.',
  'Opening a grid inside a section closes a grid that is already open in that section.',
  'Inside a grid, a heading shallower than the heading before the grid closes the grid; headings one level deeper than that start a new cell.',
  'Containers still open at the end of the document are closed automatically and reported.',
  'Unknown attributes, unknown theme names and invalid enum values are reported; the renderer falls back to defaults.',
  'Directive href attributes accept relative URLs and http, https, irc, ircs, mailto and xmpp URLs; other links are removed and reported.',
]

const SPEC_NOTES = [
  'specVersion changes only on incompatible shape changes; new keys, directives, attributes and values are added without a bump.',
  'Readers must ignore keys they do not know, attribute format values they do not know (treat the attribute as a string), and the optional forms, leaf and openAttributes fields of a directive when they do not support them.',
]

const TAB_EXAMPLES: Array<[string, number]> = [
  ['Install', 0],
  ['npmInstall', 1],
  ['Hello, World!', 2],
  ['日本', 3],
]

const HEADING_EXAMPLES = ['Getting Started', "What's New?", '日本語', 'API v2.0']

/**
 * The directive language as data: names, kinds, markers, attributes and
 * their types, theme groups, badge resolver tables, tab-value and heading
 * slug semantics, reference-table kinds and bindings, and parser
 * constraints. Generated from the registry; the build writes it to
 * `dist/directive-spec.json` (built-ins only) and the skill reference copies
 * are checked against it. Pass a site's `docs` and `directives` settings to
 * include its kinds and presets.
 */
export function getDirectiveSpec(options: DirectiveSpecOptions = {}): DirectiveSpec {
  const badge = layoutDirectiveRegistry.get('badge')
  const themes = Object.fromEntries(
    (Object.keys(DEFAULT_DIRECTIVE_THEMES) as DirectiveThemeGroupName[]).sort().map((group) => [
      group,
      {
        builtIn: DEFAULT_DIRECTIVE_THEMES[group].map((theme) => theme.name),
        fallback: getDirectiveFallbackThemeName(group),
      },
    ]),
  )

  return {
    badges: {
      intervals: [...(badge?.attributeValues?.interval ?? [])],
      origin: SHIELDS_BADGE_ORIGIN,
      queryAttributes: [...SHIELDS_BADGE_QUERY_ATTRIBUTES],
      requiredAttributes: Object.fromEntries(
        Object.entries(SHIELDS_BADGE_REQUIRED_ATTRIBUTES).map(([type, names]) => [type, [...names]]),
      ),
      styles: [...(badge?.attributeValues?.style ?? [])],
      targets: Object.fromEntries(
        Object.entries(SHIELDS_BADGE_TARGETS).map(([type, targets]) => [type, [...targets]]),
      ),
      types: [...(badge?.attributeValues?.type ?? [])],
    },
    closeMarkers: layoutDirectiveRegistry.closeMarkers.map(({ action, marker }) => ({
      closes: CLOSES[action as keyof typeof CLOSES],
      marker,
    })),
    constraints: CONSTRAINTS,
    directives: layoutDirectiveRegistry.all.map((definition) => describeDirective(definition)),
    docsTable: describeDocsTable(options.docs),
    headings: {
      slug: [
        'Lowercase; remove quotes; replace every run of characters other than a-z and 0-9 with "-"; trim "-"; an empty result becomes "section".',
        'Repeated slugs get -1, -2, … suffixes, skipping ids already emitted in the document.',
        'Only top-level headings and headings directly inside container directives get ids.',
      ],
      examples: HEADING_EXAMPLES.map((text) => [text, slugifyHeading(text)]),
    },
    index: { diagnostics: [...INDEX_DIAGNOSTIC_CODES], rules: INDEX_SPEC_RULES, sorts: [...INDEX_SORTS] },
    inline: describeInlineDirectives(),
    notes: SPEC_NOTES,
    package: '@valkyrianlabs/payload-markdown',
    presets: describePresets(options.directives),
    related: { diagnostics: [...RELATED_DIAGNOSTIC_CODES], rules: RELATED_SPEC_RULES },
    specVersion: DIRECTIVE_SPEC_VERSION,
    tabs: {
      examples: TAB_EXAMPLES.map(([raw, index]) => ({ index, raw, value: slugTabValue(raw, index) })),
      sync: { diagnostics: [INVALID_TABS_SYNC_CODE], rules: TABS_SYNC_SPEC_RULES },
      value: [
        'A tab value comes from the value attribute, else the [label], else the label attribute, else tab-N (N is the 1-based tab position).',
        'It is slugged: split camelCase with "-", lowercase, replace runs of characters other than a-z and 0-9 with "-", trim "-". An empty slug becomes tab-N.',
        'Repeated values in one tabs block get -1, -2, … suffixes.',
        'tabs default="…" matches a tab value (after slugging) first, then a raw value or label; otherwise the first enabled tab is active.',
      ],
    },
    themes,
  }
}
