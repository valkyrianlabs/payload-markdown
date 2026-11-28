import type { LeafDirective } from 'mdast-util-directive'

import type { DirectiveAttributes } from '../attributes.js'
import type { DirectiveMessageSink } from '../types.js'

import { getUnknownAttributeWarnings } from '../attributeDiagnostics.js'
import { parseLeafDirectiveLine } from '../leafSyntax.js'
import { resolveShieldsBadge, SHIELDS_BADGE_QUERY_ATTRIBUTES } from '../shields.js'
import { defineDirective } from '../types.js'
import { getSafeHref, getUnsafeHrefWarnings } from '../urls.js'

export const BADGE_TYPES = ['static', 'npm', 'github', 'debian', 'apt'] as const
export const BADGE_TARGETS = [
  'version',
  'downloads',
  'license',
  'workflow',
  'release',
  'stars',
] as const
export const BADGE_INTERVALS = ['dw', 'dm', 'dy', 'dt'] as const
export const BADGE_STYLES = ['flat', 'flat-square', 'plastic', 'for-the-badge', 'social'] as const
export const BADGE_ALLOWED_ATTRIBUTES = [
  'alt',
  'href',
  'interval',
  'message',
  'newTab',
  'package',
  'path',
  'repo',
  'src',
  'target',
  'type',
  'workflow',
  ...SHIELDS_BADGE_QUERY_ATTRIBUTES,
] as const

function validateBadgeAttributes(attributes: DirectiveAttributes): string[] {
  return [
    ...getUnknownAttributeWarnings('badge', BADGE_ALLOWED_ATTRIBUTES, attributes),
    ...getUnsafeHrefWarnings('badge', attributes),
  ]
}

function getAttribute(attributes: Record<string, boolean | string>, name: string): string | undefined {
  const value = attributes[name]

  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function getBooleanAttribute(attributes: Record<string, boolean | string>, name: string): boolean {
  const value = attributes[name]

  if (value === true) return true
  if (typeof value !== 'string') return false

  return value === 'true'
}

function stringifyAttributes(attributes: Record<string, boolean | string>): Record<string, string> {
  return Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key, String(value)]))
}

function makeBadgeImageProperties(src: string, alt: string, includeDirective: boolean) {
  return {
    alt,
    // Badge images opt out of Typography's image margins and rounding.
    className: ['not-prose', 'pmd-badge'],
    ...(includeDirective ? { dataDirective: 'badge' } : {}),
    src,
  }
}

/** Builds the `::badge` leaf (the renderer side of `leaf.build`). */
export function makeBadgeDirective(line: string, file: DirectiveMessageSink): LeafDirective | undefined {
  const parsed = parseLeafDirectiveLine(line, 'badge')
  if (!parsed) return undefined

  const attributes = parsed.attributes
  const label = parsed.label.trim()
  const href = getSafeHref(getAttribute(attributes, 'href'))
  const newTab = getBooleanAttribute(attributes, 'newTab')
  const alt = getAttribute(attributes, 'alt') ?? label

  for (const warning of parsed.warnings) file.message(warning)
  for (const warning of validateBadgeAttributes(attributes)) file.message(warning)

  const resolved = resolveShieldsBadge(attributes)

  for (const warning of resolved.warnings) file.message(warning)
  if (!resolved.src) return undefined

  const imgProperties = makeBadgeImageProperties(resolved.src, alt, !href)

  return {
    name: 'badge',
    type: 'leafDirective',
    attributes: stringifyAttributes(attributes),
    children: label ? [{ type: 'text', value: label }] : [],
    data: href
      ? {
          hChildren: [
            {
              type: 'element' as const,
              children: [],
              properties: imgProperties,
              tagName: 'img',
            },
          ],
          hName: 'a',
          hProperties: {
            className: ['pmd-badge-link'],
            dataDirective: 'badge',
            href,
            ...(newTab
              ? {
                  rel: 'noopener noreferrer',
                  target: '_blank',
                }
              : {}),
          },
        }
      : {
          // <img> is void: the [label] is the alt text and must not also be
          // emitted as visible text after the image.
          hChildren: [],
          hName: 'img',
          hProperties: imgProperties,
        },
  }
}

/** Editor diagnostics for a `::badge` line (the editor side of `leaf.lint`). */
function lintBadgeLine(text: string): string[] {
  const parsed = parseLeafDirectiveLine(text, 'badge')
  if (!parsed) return []

  return [
    ...parsed.warnings,
    ...validateBadgeAttributes(parsed.attributes),
    ...resolveShieldsBadge(parsed.attributes).warnings,
  ]
}

export const badgeDirective = defineDirective({
  name: 'badge',
  allowedAttributes: BADGE_ALLOWED_ATTRIBUTES,
  attributeTypes: {
    cacheSeconds: { type: 'number', min: 0 },
    href: { type: 'url' },
    src: { type: 'url' },
  },
  attributeValues: {
    type: BADGE_TYPES,
    interval: BADGE_INTERVALS,
    newTab: ['true', 'false'],
    style: BADGE_STYLES,
    target: BADGE_TARGETS,
  },
  defaultAttributes: {
    newTab: 'false',
  },
  description: 'img.shields.io badge with curated resolvers and strict Shields escape hatches.',
  editor: {
    detail: 'Shields badge leaf directive',
    label: '::badge',
    snippet:
      '::badge[${npm version}]{\n  type="${npm}"\n  target="${version}"\n  package="${package-name}"\n}\n${}',
  },
  kind: 'badge',
  // No applyHast: the builder emits the final <img> (or <a><img></a>), so the
  // leaf carries no layout marker.
  leaf: {
    build: (line, sink) => makeBadgeDirective(line, sink),
    lint: (line) => lintBadgeLine(line),
  },
  public: true,
  sanitize: {
    a: ['className', 'dataDirective', 'href', 'rel', 'target'],
    img: ['alt', 'className', 'dataDirective', 'src'],
  },
  supportsAttributes: true,
  tagName: 'img',
  validateAttributes: ({ attributes }) => validateBadgeAttributes(attributes),
})
