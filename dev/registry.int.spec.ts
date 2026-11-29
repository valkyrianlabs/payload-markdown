import type { Schema } from 'hast-util-sanitize'

import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, expectTypeOf, it } from 'vitest'

import type {
  GridDirectiveName,
  LayoutDirectiveKind,
  LayoutDirectiveName,
  MarkdownDirectiveName,
  StaticDirectiveName,
} from '../src/directives/types'

import { CODE_META_SANITIZE_ATTRIBUTES, createSanitizeSchema, sanitizeSchema } from '../src/core/sanitizeSchema'
import { layoutDirectiveRegistry } from '../src/directives/registry'

/**
 * Self-describing directive definitions: everything the pipeline, the spec
 * and the sanitizer need is declared on the definition. These checks keep the
 * declarations consistent and the derived sanitize schema equivalent to the
 * 1.8.1 hand-written one.
 */

type AttributeDefinition = [string, ...unknown[]] | string

function revive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revive)
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.regexp === 'string' && typeof record.flags === 'string')
      return new RegExp(record.regexp, record.flags)

    return Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, revive(entry)]))
  }

  return value
}

const frozen = revive(
  JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'golden/sanitize-schema-1.8.1.json'), 'utf8')),
) as Schema

/** What hast-util-sanitize sees per property: the first definition with that name wins. */
function effectiveDefinitions(definitions: readonly AttributeDefinition[] | undefined) {
  const byName = new Map<string, AttributeDefinition>()

  for (const definition of definitions ?? []) {
    const name = typeof definition === 'string' ? definition : definition[0]
    if (!byName.has(name)) byName.set(name, definition)
  }

  return Object.fromEntries([...byName].sort(([a], [b]) => a.localeCompare(b)))
}

/**
 * Directives added after 1.8.1, and the pipeline properties code fence meta
 * added (`CODE_META_SANITIZE_ATTRIBUTES`): their allowlists are the only
 * difference from the frozen schema.
 */
const ADDED_AFTER_1_8_1 = new Set(['docs-table', 'entry', 'exchange', 'index', 'related', 'usage'])
/** Properties 1.8.1 directives gained since (tabs `sync`); left out of the 1.8.1 comparison. */
const PROPERTIES_ADDED_AFTER_1_8_1: Record<string, Record<string, readonly string[]>> = { tabs: { section: ['dataTabsSync'] } }
const schema181 = createSanitizeSchema(
  layoutDirectiveRegistry.all
    .filter((definition) => !ADDED_AFTER_1_8_1.has(definition.name))
    .map((definition) => {
      const added = PROPERTIES_ADDED_AFTER_1_8_1[definition.name]
      if (!added || !definition.sanitize) return definition

      return {
        ...definition,
        sanitize: Object.fromEntries(
          Object.entries(definition.sanitize).map(([tag, names]) => [tag, names?.filter((name) => !added[tag]?.includes(name))]),
        ),
      }
    }),
  [],
)

describe('derived sanitize schema', () => {
  it('keeps exactly the properties 1.8.1 kept, with the same first definitions', () => {
    const tags = new Set([...Object.keys(frozen.attributes ?? {}), ...Object.keys(schema181.attributes ?? {})])

    for (const tag of tags)
      expect(
        effectiveDefinitions(schema181.attributes?.[tag] as AttributeDefinition[] | undefined),
        `attributes.${tag}`,
      ).toStrictEqual(effectiveDefinitions(frozen.attributes?.[tag] as AttributeDefinition[] | undefined))
  })

  it('allows the same tag names and keeps every other schema option', () => {
    expect(new Set(schema181.tagNames)).toStrictEqual(new Set(frozen.tagNames))

    const { attributes: _a, tagNames: _t, ...rest } = schema181
    const { attributes: _fa, tagNames: _ft, ...frozenRest } = frozen

    expect(rest).toStrictEqual(frozenRest)
  })

  it('only adds the newer directives\' own properties (pipeline markers only) to it', () => {
    const added: Record<string, string[]> = {}

    for (const [tag, definitions] of Object.entries(sanitizeSchema.attributes ?? {})) {
      const before = new Set(Object.keys(effectiveDefinitions(schema181.attributes?.[tag] as AttributeDefinition[] | undefined)))
      const extra = Object.keys(effectiveDefinitions(definitions as AttributeDefinition[])).filter((name) => !before.has(name))

      if (extra.length > 0) added[tag] = extra.sort()
    }

    expect(added).toEqual({
      a: ['dataVlRelatedLink'],
      div: [
        'dataExchangeId',
        'dataVlDocsEntry',
        'dataVlDocsField',
        'dataVlDocsFields',
        'dataVlDocsStandalone',
        'dataVlDocsTable',
      ],
      li: ['dataVlRelatedItem'],
      nav: ['dataVlIndex', 'dataVlRelated'],
      ol: ['dataVlRelatedList'],
      p: ['dataVlDocsSummary'],
      pre: [...CODE_META_SANITIZE_ATTRIBUTES.pre].sort(),
      section: ['dataTabsSync'],
      // The inline-role marker (src/directives/inline; raw HTML loses it at the trust boundary).
      span: ['dataVlInline'],
      table: ['dataVlDocsSource'],
      tr: ['dataVlDocsHead', 'dataVlDocsRow'],
      ul: ['dataVlRelatedList'],
    })
    expect(new Set(sanitizeSchema.tagNames)).toStrictEqual(new Set(schema181.tagNames))
  })

  it('takes every directive-specific property from a definition', () => {
    for (const definition of layoutDirectiveRegistry.all) {
      for (const [tag, names] of Object.entries(definition.sanitize ?? {}))
        for (const name of names ?? [])
          expect(
            (sanitizeSchema.attributes?.[tag] ?? []).some((entry) => (typeof entry === 'string' ? entry : entry[0]) === name),
            `${definition.name}: ${tag}.${name}`,
          ).toBe(true)

      if (definition.container)
        expect(sanitizeSchema.attributes?.[definition.tagName], definition.name).toContain('dataVlLayout')
    }
  })
})

describe('directive definitions', () => {
  it('derive the name, kind and grid unions from the registry', () => {
    expectTypeOf<MarkdownDirectiveName>().toEqualTypeOf<
      | '2col'
      | '3col'
      | 'badge'
      | 'badges'
      | 'button'
      | 'buttons'
      | 'callout'
      | 'card'
      | 'cards'
      | 'cell'
      | 'details'
      | 'docs-table'
      | 'entry'
      | 'exchange'
      | 'index'
      | 'related'
      | 'section'
      | 'steps'
      | 'tab'
      | 'tabs'
      | 'toc'
      | 'usage'
    >()
    expectTypeOf<GridDirectiveName>().toEqualTypeOf<'2col' | '3col'>()
    expectTypeOf<LayoutDirectiveName>().toEqualTypeOf<'2col' | '3col' | 'cell' | 'section'>()
    expectTypeOf<StaticDirectiveName>().toEqualTypeOf<
      | 'badge'
      | 'badges'
      | 'button'
      | 'buttons'
      | 'callout'
      | 'card'
      | 'cards'
      | 'details'
      | 'docs-table'
      | 'entry'
      | 'exchange'
      | 'index'
      | 'related'
      | 'steps'
      | 'tab'
      | 'tabs'
      | 'toc'
      | 'usage'
    >()
    expectTypeOf<LayoutDirectiveKind>().toEqualTypeOf<
      | 'badge'
      | 'badges'
      | 'button'
      | 'buttons'
      | 'callout'
      | 'card'
      | 'cards'
      | 'cell'
      | 'details'
      | 'docs-table'
      | 'entry'
      | 'exchange'
      | 'grid'
      | 'index'
      | 'related'
      | 'section'
      | 'steps'
      | 'tab'
      | 'tabs'
      | 'toc'
      | 'usage'
    >()
  })

  it('have unique names and at least one form', () => {
    const names = layoutDirectiveRegistry.all.map((definition) => definition.name)

    expect(new Set(names).size).toBe(names.length)

    for (const definition of layoutDirectiveRegistry.all)
      expect(Boolean(definition.container || ('leaf' in definition && definition.leaf)), definition.name).toBe(true)
  })

  it('declare types, values, themes and defaults only for allowed attributes', () => {
    for (const definition of layoutDirectiveRegistry.all) {
      const allowed = definition.allowedAttributes ?? []

      for (const record of [
        definition.attributeTypes,
        definition.attributeValues,
        definition.themeAttributes,
        definition.defaultAttributes,
      ])
        for (const name of Object.keys(record ?? {}))
          expect(allowed, `${definition.name}.${name}`).toContain(name)

      if (definition.container?.labelAttribute)
        expect(allowed, `${definition.name} label`).toContain(definition.container.labelAttribute)
    }
  })

  it('close with markers the grammar knows', () => {
    const known = layoutDirectiveRegistry.closeMarkers.map(({ marker }) => marker)

    for (const definition of layoutDirectiveRegistry.all) {
      const markers = layoutDirectiveRegistry.getCloseMarkers(definition)

      if (definition.container) expect(markers, definition.name).toContain(':::')
      for (const marker of markers) expect(known, definition.name).toContain(marker)
    }
  })

  it('give leaf directives a builder and an editor lint, or a wrapped block', () => {
    for (const name of layoutDirectiveRegistry.leafDirectiveNames) {
      const definition = layoutDirectiveRegistry.get(name)
      const leaf = definition?.leaf

      if (leaf && 'wraps' in leaf) {
        // A wrapper leaf is the container form around the next block.
        expect(definition?.container, name).toBeDefined()
        expect(leaf.missing.code, name).toMatch(/^[a-z-]+$/)
        continue
      }

      expect(typeof leaf?.build, name).toBe('function')
      expect(typeof leaf?.lint, name).toBe('function')
      // The marker only exists to run applyHast.
      if (leaf?.marker) expect(typeof definition?.applyHast, name).toBe('function')
    }
  })
})
