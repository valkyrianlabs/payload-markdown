import type {
  MarkdownDocsConfig,
  MarkdownDocsFieldRender,
  MarkdownDocsKind,
  MarkdownDocsKindField,
} from '../../types/core.js'

/**
 * Reference-table kinds as data. A kind sets default columns, header aliases,
 * how each field renders, which fields are prose, the default layout and the
 * tree separator. Nothing here is specific to one product: sites add or change
 * kinds through `docs.kinds`, resolved like themes and palettes.
 */

export type ResolvedDocsKindField = {
  aliases: string[]
  inline: boolean
  label: string
  prose: boolean
  render: MarkdownDocsFieldRender
}

export type ResolvedDocsKind = {
  columns?: string[]
  description?: string
  empty: string[]
  entry: string
  entryKinds: Array<{ kind: string; prefix: string }>
  fields: Record<string, ResolvedDocsKindField>
  layout: 'list' | 'table' | 'tree'
  name: string
  tree?: string
}

export const DOCS_FIELD_RENDERS: readonly MarkdownDocsFieldRender[] = ['badge', 'boolean', 'code', 'markdown', 'type']

export const DOCS_LAYOUTS = ['table', 'tree', 'list'] as const

/** Fields every kind knows (the entry model of the proposal, section 6.1). */
const COMMON_FIELDS: Record<string, MarkdownDocsKindField> = {
  name: { label: 'Name', render: 'code' },
  type: { aliases: ['type', 'types', 'value type'], label: 'Type', render: 'type' },
  aliases: { aliases: ['aliases', 'alias'], label: 'Aliases', render: 'code' },
  args: { aliases: ['args', 'arguments'], inline: true, label: 'Arguments', render: 'code' },
  default: { aliases: ['default', 'default value', 'defaults'], label: 'Default', render: 'code' },
  deprecated: { aliases: ['deprecated'], label: 'Deprecated', render: 'badge' },
  required: { aliases: ['required'], label: 'Required', render: 'boolean' },
  shipped: { aliases: ['shipped', 'packaged'], label: 'Shipped', render: 'code' },
  since: { aliases: ['since', 'added', 'introduced'], label: 'Since', render: 'badge' },
  summary: {
    aliases: ['summary', 'description', 'meaning', 'what it does'],
    label: 'Summary',
    prose: true,
    render: 'markdown',
  },
}

const DEFAULT_EMPTY_MARKS = ['—', '–', '-']

/**
 * Built-in kinds (Appendix A.4). `generic` keeps the columns exactly as
 * authored; the others give entries-only tables default columns.
 */
export const BUILT_IN_DOCS_KINDS: Record<string, MarkdownDocsKind> = {
  commands: {
    columns: ['name', 'summary'],
    description: 'Commands with their arguments; options nest under them.',
    entry: 'command',
    entryKinds: [{ kind: 'option', prefix: '-' }],
    fields: { name: { label: 'Command' } },
    layout: 'tree',
  },
  env: {
    columns: ['name', 'default', 'summary'],
    description: 'Environment variables.',
    entry: 'env',
    fields: { name: { label: 'Variable' } },
  },
  errors: {
    columns: ['name', 'summary'],
    description: 'Error codes.',
    entry: 'error',
    fields: { name: { label: 'Code' } },
  },
  'exit-codes': {
    columns: ['name', 'summary'],
    description: 'Process exit codes.',
    entry: 'exit-code',
    fields: { name: { label: 'Code' } },
  },
  fields: {
    columns: ['name', 'type', 'default', 'summary'],
    description: 'Configuration keys and structure fields, nested by ".".',
    entry: 'field',
    fields: { name: { label: 'Key' } },
    layout: 'tree',
    tree: '.',
  },
  generic: {
    description: 'Columns exactly as authored.',
    empty: DEFAULT_EMPTY_MARKS,
    entry: 'entry',
    fields: COMMON_FIELDS,
    layout: 'table',
  },
  matrix: {
    description: 'Support matrices: yes, no and partial cells become labelled marks.',
    entry: 'row',
    fields: { name: { label: 'Name', render: 'markdown' }, '*': { render: 'boolean' } },
  },
  options: {
    columns: ['name', 'type', 'default', 'summary'],
    description: 'Command-line options and flags.',
    entry: 'option',
  },
  params: {
    columns: ['name', 'type', 'required', 'summary'],
    description: 'Positional and API parameters.',
    entry: 'param',
  },
  paths: {
    columns: ['name', 'owner', 'mode', 'summary'],
    description: 'Files and directories, nested by "/".',
    entry: 'path',
    fields: {
      name: { label: 'Path' },
      mode: { aliases: ['mode', 'permissions'], label: 'Mode', render: 'code' },
      owner: { aliases: ['owner'], label: 'Owner', render: 'code' },
      summary: { aliases: ['purpose'], label: 'Purpose' },
    },
    layout: 'tree',
    tree: '/',
  },
  problems: {
    columns: ['name', 'cause', 'fix'],
    description: 'Symptoms with their cause and fix.',
    entry: 'problem',
    fields: {
      name: { aliases: ['symptom', 'problem'], label: 'Symptom', render: 'markdown' },
      cause: { aliases: ['cause', 'reason'], label: 'Cause', render: 'markdown' },
      fix: { aliases: ['fix', 'solution', 'resolution'], label: 'Fix', render: 'markdown' },
    },
    layout: 'list',
  },
  returns: {
    columns: ['name', 'summary'],
    description: 'Return values.',
    entry: 'return',
    fields: { name: { label: 'Value' } },
  },
  terms: {
    columns: ['name', 'summary'],
    description: 'Glossary terms and definitions.',
    entry: 'term',
    fields: {
      name: { label: 'Term', render: 'markdown' },
      summary: { aliases: ['definition'], label: 'Definition' },
    },
    layout: 'list',
  },
}

/** Field key that sets the rendering of fields a kind does not list (`matrix`). */
export const DOCS_OTHER_FIELDS_KEY = '*'

export const GENERIC_DOCS_KIND = 'generic'

function mergeFields(
  base: Record<string, MarkdownDocsKindField> | undefined,
  extra: Record<string, MarkdownDocsKindField> | undefined,
): Record<string, MarkdownDocsKindField> {
  const merged: Record<string, MarkdownDocsKindField> = { ...(base ?? {}) }

  for (const [key, field] of Object.entries(extra ?? {})) merged[key] = { ...(merged[key] ?? {}), ...field }

  return merged
}

/** Merges kind layers by name; a later layer changes a kind field by field. */
export function mergeDocsKinds(
  ...layers: Array<Record<string, MarkdownDocsKind> | undefined>
): Record<string, MarkdownDocsKind> {
  const merged: Record<string, MarkdownDocsKind> = {}

  for (const layer of layers)
    for (const [name, kind] of Object.entries(layer ?? {})) {
      if (!kind || typeof kind !== 'object') continue

      const current = merged[name]
      merged[name] = current
        ? { ...current, ...kind, fields: mergeFields(current.fields, kind.fields) }
        : { ...kind, ...(kind.fields ? { fields: { ...kind.fields } } : {}) }
    }

  return merged
}

/** Merges `docs` config layers (plugin, collection, render); `undefined` when none sets anything. */
export function mergeMarkdownDocsConfigs(
  ...configs: Array<MarkdownDocsConfig | undefined>
): MarkdownDocsConfig | undefined {
  const present = configs.filter((config): config is MarkdownDocsConfig => Boolean(config?.kinds))
  if (present.length === 0) return undefined

  return { kinds: mergeDocsKinds(...present.map((config) => config.kinds)) }
}

function capitalise(key: string): string {
  const words = key.replace(/[-_]+/g, ' ').trim()

  return words ? `${words[0].toUpperCase()}${words.slice(1)}` : key
}

function resolveField(key: string, field: MarkdownDocsKindField | undefined): ResolvedDocsKindField {
  return {
    aliases: (field?.aliases ?? []).map((alias) => normalizeHeader(alias)),
    inline: Boolean(field?.inline),
    label: field?.label ?? capitalise(key),
    prose: Boolean(field?.prose),
    render: field?.render && DOCS_FIELD_RENDERS.includes(field.render) ? field.render : 'markdown',
  }
}

/** Header text compared with aliases: trimmed, lowercased, whitespace collapsed. */
export function normalizeHeader(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** The kinds a render knows: built-ins, then the configured layers (`docs.kinds`). */
export function getDocsKindDefinitions(docs?: MarkdownDocsConfig): Record<string, MarkdownDocsKind> {
  return mergeDocsKinds(BUILT_IN_DOCS_KINDS, docs?.kinds)
}

// Only names a layer defines are cached (never misses), so authored text cannot grow it.
const resolvedCache = new WeakMap<object, Map<string, ResolvedDocsKind>>()
const NO_CONFIG = {}

/**
 * Resolves a kind with its `extends` chain (default `generic`). Returns
 * `undefined` for a name no layer defines.
 */
export function resolveDocsKind(name: string, docs?: MarkdownDocsConfig): ResolvedDocsKind | undefined {
  const cacheKey = docs?.kinds ?? NO_CONFIG
  let cache = resolvedCache.get(cacheKey)

  if (!cache) {
    cache = new Map()
    resolvedCache.set(cacheKey, cache)
  }

  const cached = cache.get(name)
  if (cached) return cached

  const definitions = getDocsKindDefinitions(docs)
  const chain: MarkdownDocsKind[] = []
  const seen = new Set<string>()
  let current: string | undefined = name

  while (current !== undefined && !seen.has(current)) {
    const definition: MarkdownDocsKind | undefined = Object.prototype.hasOwnProperty.call(definitions, current)
      ? definitions[current]
      : undefined
    if (!definition) break

    seen.add(current)
    chain.unshift(definition)
    current = current === GENERIC_DOCS_KIND ? undefined : (definition.extends ?? GENERIC_DOCS_KIND)
  }

  if (!seen.has(name)) return undefined

  const flat = chain.reduce<MarkdownDocsKind>(
    (merged, layer) => ({ ...merged, ...layer, fields: mergeFields(merged.fields, layer.fields) }),
    {},
  )
  const fields = Object.fromEntries(
    Object.entries(flat.fields ?? {}).map(([key, field]) => [key, resolveField(key, field)]),
  )

  fields.name ??= resolveField('name', COMMON_FIELDS.name)
  fields.summary ??= resolveField('summary', COMMON_FIELDS.summary)

  const resolved: ResolvedDocsKind = {
    ...(flat.columns ? { columns: [...flat.columns] } : {}),
    empty: [...(flat.empty ?? DEFAULT_EMPTY_MARKS)],
    entry: flat.entry ?? 'entry',
    entryKinds: (flat.entryKinds ?? []).flatMap((rule) =>
      rule && typeof rule.kind === 'string' && typeof rule.prefix === 'string' && rule.prefix
        ? [{ kind: rule.kind, prefix: rule.prefix }]
        : [],
    ),
    fields,
    ...(flat.description ? { description: flat.description } : {}),
    name,
    layout: flat.layout && DOCS_LAYOUTS.includes(flat.layout) ? flat.layout : 'table',
    ...(flat.tree ? { tree: flat.tree } : {}),
  }

  cache.set(name, resolved)

  return resolved
}

/** Number of cached resolved kinds for a config (tests: misses are never cached). */
export function getResolvedDocsKindCacheSize(docs?: MarkdownDocsConfig): number {
  return resolvedCache.get(docs?.kinds ?? NO_CONFIG)?.size ?? 0
}

/** Names of every known kind, built-ins first. */
export function getDocsKindNames(docs?: MarkdownDocsConfig): string[] {
  return Object.keys(getDocsKindDefinitions(docs))
}

/** A field's definition in a kind; unknown keys use the kind's `*` field, else plain Markdown. */
export function getDocsKindField(kind: ResolvedDocsKind, key: string): ResolvedDocsKindField {
  if (key !== DOCS_OTHER_FIELDS_KEY && Object.prototype.hasOwnProperty.call(kind.fields, key)) return kind.fields[key]

  const other = kind.fields[DOCS_OTHER_FIELDS_KEY]

  return other ? { ...other, aliases: [], label: capitalise(key) } : resolveField(key, undefined)
}

/** Maps a header text to a field key through the kind's aliases, else its slug. */
export function mapHeaderToField(kind: ResolvedDocsKind, headerText: string, index: number): string {
  const normalized = normalizeHeader(headerText)

  for (const [key, field] of Object.entries(kind.fields)) {
    if (key === DOCS_OTHER_FIELDS_KEY || key === 'name') continue
    if (field.aliases.includes(normalized)) return key
  }

  const slug = normalized.replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

  return slug && slug !== 'name' ? slug : `column-${index + 1}`
}

/** The kind of one row: the first `entryKinds` rule whose prefix starts the name, else the kind's `entry`. */
export function getDocsRowKind(kind: ResolvedDocsKind, name: string): string {
  return kind.entryKinds.find((rule) => name.startsWith(rule.prefix))?.kind ?? kind.entry
}

/**
 * The table kind an entry `kind` names: a kind name (`options`) or a kind's
 * entry name (`option`). `undefined` when none matches.
 */
export function findDocsKindForEntry(value: string, docs?: MarkdownDocsConfig): ResolvedDocsKind | undefined {
  const direct = resolveDocsKind(value, docs)
  if (direct) return direct

  for (const name of getDocsKindNames(docs)) {
    const kind = resolveDocsKind(name, docs)
    if (kind && (kind.entry === value || kind.entryKinds.some((rule) => rule.kind === value))) return kind
  }

  return undefined
}

/** Spec form of the kinds (resolved, JSON-friendly). */
export function describeDocsKinds(docs?: MarkdownDocsConfig) {
  return Object.fromEntries(
    getDocsKindNames(docs).map((name) => {
      const kind = resolveDocsKind(name, docs)!

      return [
        name,
        {
          ...(kind.description ? { description: kind.description } : {}),
          ...(kind.columns ? { columns: kind.columns } : {}),
          empty: kind.empty,
          entry: kind.entry,
          ...(kind.entryKinds.length
            ? { entryKinds: kind.entryKinds.map((rule) => ({ kind: rule.kind, prefix: rule.prefix })) }
            : {}),
          fields: Object.fromEntries(
            Object.entries(kind.fields)
              .sort(([left], [right]) => left.localeCompare(right))
              .map(([key, field]) => [
                key,
                {
                  ...(field.aliases.length ? { aliases: field.aliases } : {}),
                  ...(field.inline ? { inline: true } : {}),
                  label: field.label,
                  prose: field.prose,
                  render: field.render,
                },
              ]),
          ),
          layout: kind.layout,
          ...(kind.tree ? { tree: kind.tree } : {}),
        },
      ]
    }),
  )
}
