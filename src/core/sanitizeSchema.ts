import type { Schema } from 'hast-util-sanitize'

import { defaultSchema } from 'rehype-sanitize'

import type { LayoutDirectiveDefinition } from '../directives/types.js'

import { layoutDirectiveRegistry } from '../directives/registry.js'

type SanitizeAttributeValue = boolean | null | number | RegExp | string | undefined
type SanitizeAttributeDefinition = [string, ...SanitizeAttributeValue[]] | string

/**
 * Properties the pipeline keeps beyond rehype-sanitize's defaults that no
 * directive definition declares: heading anchors, footnotes, Shiki output,
 * and hooks of elements that directives build after sanitizing (and that raw
 * HTML may therefore also carry). Directive-specific properties live on the
 * definitions (`sanitize`), see `createSanitizeSchema`.
 */
const BASE_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  a: ['dataDirectiveLink', 'title'],
  article: [
    'className',
    'dataStepCard',
    'dataTabPanel',
    'dataTabValue',
    'hidden',
    'id',
    'role',
    'tabIndex',
  ],
  button: [
    'ariaControls',
    'ariaSelected',
    'className',
    'dataTabTrigger',
    'dataTabValue',
    'disabled',
    'id',
    'role',
    'tabIndex',
    'type',
  ],
  code: ['className', 'tabIndex'],
  div: [
    'dataDirectiveBody',
    'dataDirectiveTitle',
    'dataEyebrow',
    'dataHref',
    'dataTabsList',
    'dataTabPanel',
    'dataTabTrigger',
    'dataTabValue',
    'hidden',
    'id',
    'role',
    'tabIndex',
  ],
  h1: ['dataDirectiveTitle', 'dataHeadingAnchor', 'id'],
  h2: ['dataDirectiveTitle', 'dataHeadingAnchor', 'id'],
  h3: ['dataDirectiveTitle', 'dataHeadingAnchor', 'id'],
  h4: ['dataHeadingAnchor', 'id'],
  h5: ['dataHeadingAnchor', 'id'],
  h6: ['dataHeadingAnchor', 'id'],
  img: ['title', 'width', 'height'],
  li: ['dataStep'],
  p: ['className', 'dataDirectiveEyebrow'],
  pre: ['className', 'tabindex'],
  section: ['dataCellTheme', 'dataStack', 'dataTabValue', 'dataVlCellHeadingDepth', 'role'],
  span: ['className', 'dataStepNumber', 'style'],
  summary: ['className'],
}

/**
 * What code fence meta (src/core/codeMeta.ts, added after 1.8.1) leaves on
 * Shiki's `<pre>` for the stages after sanitizing: the `title` (wrapped into
 * a `<figure>` by rehypeCodeFigures) and the `terminal` marker the copy
 * button reads. Raw HTML cannot set either (rehypeTrustBoundary).
 */
export const CODE_META_SANITIZE_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  pre: ['dataCodeTitle', 'dataTerminal'],
}

/** Tag names allowed beyond the defaults that no definition brings in. */
const BASE_TAG_NAMES: readonly string[] = ['br', 'button', 'span', 'summary']

function getDefaultAttributeDefinitions(tagName: string): SanitizeAttributeDefinition[] {
  return (defaultSchema.attributes?.[tagName] as SanitizeAttributeDefinition[] | undefined) ?? []
}

function addAll(target: Map<string, string[]>, tagName: string, names: readonly string[]) {
  const list = target.get(tagName) ?? []

  for (const name of names) if (!list.includes(name)) list.push(name)
  target.set(tagName, list)
}

/**
 * The rehype-sanitize schema: the defaults, then the base allowlist, then
 * what each directive declares. A directive's element gets `dataVlLayout`
 * when it carries the layout marker. Default entries come first because the
 * first definition of a property wins (`['className', 'data-footnote-backref']`
 * on `a` keeps restricting link classes).
 */
export function createSanitizeSchema(
  definitions: readonly LayoutDirectiveDefinition[],
  pipelineAttributes: ReadonlyArray<Readonly<Record<string, readonly string[]>>> = [CODE_META_SANITIZE_ATTRIBUTES],
): Schema {
  const extra = new Map<string, string[]>()
  const tagNames: string[] = [...BASE_TAG_NAMES]

  for (const [tagName, names] of Object.entries(BASE_ATTRIBUTES)) addAll(extra, tagName, names)
  for (const attributes of pipelineAttributes)
    for (const [tagName, names] of Object.entries(attributes)) addAll(extra, tagName, names)

  for (const definition of definitions) {
    if (
      layoutDirectiveRegistry.receivesLayoutMarker(definition, 'container') ||
      layoutDirectiveRegistry.receivesLayoutMarker(definition, 'leaf')
    ) {
      addAll(extra, definition.tagName, ['dataVlLayout'])
      tagNames.push(definition.tagName)
    }

    for (const [tagName, names] of Object.entries(definition.sanitize ?? {})) {
      if (!names) continue

      addAll(extra, tagName, names)
      tagNames.push(tagName)
    }
  }

  const attributes: NonNullable<Schema['attributes']> = { ...(defaultSchema.attributes ?? {}) }

  for (const [tagName, names] of extra)
    attributes[tagName] = [...getDefaultAttributeDefinitions(tagName), ...names]

  return {
    ...defaultSchema,
    attributes,
    // Clobber protection for author raw HTML is applied by rehypeTrustBoundary
    // (raw-HTML ids/names get the default `user-content-` prefix there), so the
    // pipeline's own heading, footnote and tab ids stay unprefixed.
    clobberPrefix: '',
    tagNames: [...new Set([...(defaultSchema.tagNames ?? []), ...tagNames])],
  }
}

/**
 * Inline roles (`:kbd[…]` …) reach the sanitizer as `span[data-vl-inline]`
 * and are rebuilt after it; raw HTML loses the marker at the trust boundary.
 * They have their own registry, so their allowlist is added here.
 */
function withInlineRoles(schema: Schema): Schema {
  const attributes = { ...(schema.attributes ?? {}) }

  attributes.span = [...(attributes.span ?? []), 'dataVlInline']

  // span is a base tag name already.
  return { ...schema, attributes }
}

export const sanitizeSchema: Schema = withInlineRoles(createSanitizeSchema(layoutDirectiveRegistry.all))
