import type {
  DirectiveCloseMarker,
  DirectiveLeafWrapperForm,
  GridDirectiveName,
  LayoutDirectiveDefinition,
  LayoutName,
  LayoutToken,
  MarkdownDirectiveName,
} from './types.js'

import { normalizePayloadMarkdownIconRef } from '../icons/refs.js'
import { getUnknownAttributeWarnings } from './attributeDiagnostics.js'
import { parseDirectiveLine } from './attributes.js'
import { badgeDirective } from './definitions/badge.js'
import { badgesDirective } from './definitions/badges.js'
import { buttonDirective } from './definitions/button.js'
import { buttonsDirective } from './definitions/buttons.js'
import { calloutDirective } from './definitions/callout.js'
import { cardDirective } from './definitions/card.js'
import { cardsDirective } from './definitions/cards.js'
import { cellDirective } from './definitions/cell.js'
import { columnDirectives } from './definitions/columns.js'
import { detailsDirective } from './definitions/details.js'
import { docsTableDirective } from './definitions/docsTable.js'
import { entryDirective } from './definitions/entry.js'
import { exchangeDirective } from './definitions/exchange.js'
import { indexDirective } from './definitions/pageIndex.js'
import { relatedDirective } from './definitions/related.js'
import { sectionDirective } from './definitions/section.js'
import { stepsDirective } from './definitions/steps.js'
import { tabDirective } from './definitions/tab.js'
import { tabsDirective } from './definitions/tabs.js'
import { tocDirective } from './definitions/toc.js'
import { usageDirective } from './definitions/usage.js'

/**
 * Every directive, in registry order (the order of the spec, the editor
 * completions and the leaf diagnostics). A directive is one definition file
 * under definitions/ plus an entry here; names, kinds, the sanitize
 * allowlist, the spec and the leaf pipeline are derived from the definitions.
 */
export const directiveDefinitions = [
  sectionDirective,
  ...columnDirectives,
  cellDirective,
  buttonDirective,
  buttonsDirective,
  badgeDirective,
  badgesDirective,
  calloutDirective,
  detailsDirective,
  tocDirective,
  stepsDirective,
  cardsDirective,
  cardDirective,
  tabsDirective,
  tabDirective,
  docsTableDirective,
  entryDirective,
  relatedDirective,
  indexDirective,
  usageDirective,
  exchangeDirective,
] as const satisfies readonly LayoutDirectiveDefinition[]

const definitionsByName = new Map<string, LayoutDirectiveDefinition>(
  directiveDefinitions.map((definition) => [definition.name, definition]),
)

/**
 * Close markers and the layout action each produces (the directive grammar;
 * a container lists the ones that close it in `container.closeMarkers`).
 */
const closeMarkers = new Map<DirectiveCloseMarker, LayoutToken>([
  [':::', { type: 'vlLayoutToken', action: 'close' }],
  [':::end', { type: 'vlLayoutToken', action: 'closeSection' }],
  [':::endcol', { type: 'vlLayoutToken', action: 'closeGrid' }],
  [':::endsection', { type: 'vlLayoutToken', action: 'closeSection' }],
])

const DEFAULT_CLOSE_MARKERS: readonly DirectiveCloseMarker[] = [':::']

function cloneToken(token: LayoutToken): LayoutToken {
  return { ...token }
}

type ParseMarkdownLineResult = {
  diagnostics: string[]
  token: LayoutToken | null
}

function getDirectiveDefinition(name: string): LayoutDirectiveDefinition | undefined {
  return definitionsByName.get(name)
}

function isSupportedDirectiveName(name: string): name is MarkdownDirectiveName {
  return definitionsByName.has(name)
}

/** Directives with a container form (`:::name…`). */
function isContainerName(name: MarkdownDirectiveName): name is LayoutName {
  return Boolean(getDirectiveDefinition(name)?.container)
}

/** Leaf directives (`::name[label]{…}`): definitions with a leaf form. */
const leafDirectiveNames: readonly string[] = directiveDefinitions
  .filter((definition) => 'leaf' in definition && definition.leaf)
  .map((definition) => definition.name)

const gridDirectiveNames: readonly string[] = directiveDefinitions
  .filter((definition) => definition.kind === 'grid')
  .map((definition) => definition.name)

function getPublicDefinitions(): LayoutDirectiveDefinition[] {
  return directiveDefinitions.filter((definition) => definition.public)
}

/** Opening marker of a definition's primary form: `:::name` (container) or `::name` (leaf). */
function getOpenMarker(definition: LayoutDirectiveDefinition): string {
  return definition.container ? `:::${definition.name}` : `::${definition.name}`
}

/** Markers that close a container directive; empty for leaf-only directives. */
function getDefinitionCloseMarkers(definition: LayoutDirectiveDefinition): readonly DirectiveCloseMarker[] {
  if (!definition.container) return []

  return definition.container.closeMarkers ?? DEFAULT_CLOSE_MARKERS
}

/**
 * Whether the directive's element carries the `data-vl-layout` marker that
 * runs its `applyHast` after sanitizing: every container, and leaves that
 * ask for it (`leaf.marker`).
 */
function receivesLayoutMarker(definition: LayoutDirectiveDefinition, form: 'container' | 'leaf'): boolean {
  if (form === 'container') return Boolean(definition.container)

  return Boolean(definition.leaf && 'marker' in definition.leaf && definition.leaf.marker)
}

function getLabelConflictDiagnostics(
  definition: LayoutDirectiveDefinition,
  label: string | undefined,
  attributes: Record<string, boolean | string>,
): string[] {
  const labelAttribute = definition.container?.labelAttribute
  if (!labelAttribute) return []

  const normalizedLabel = label?.trim()
  const attributeTitle = attributes[labelAttribute]
  if (!normalizedLabel || typeof attributeTitle !== 'string' || !attributeTitle.trim()) return []
  if (normalizedLabel === attributeTitle.trim()) return []

  return [
    `Directive has both [Label] and ${labelAttribute}. [Label] is preferred; remove one to avoid ambiguity.`,
  ]
}

export function getUnexpectedTextDiagnostic(marker: string, text: string): string {
  const preview = text.length > 40 ? `${text.slice(0, 40)}…` : text

  return `Unexpected text "${preview}" after "${marker}". Directive attributes must be wrapped in {…}; the line is rendered as text.`
}

function parseMarkdownLineDetailed(text: string): ParseMarkdownLineResult {
  const trimmed = text.trim()
  const closeToken = closeMarkers.get(trimmed as DirectiveCloseMarker)

  if (closeToken)
    return {
      diagnostics: [],
      token: cloneToken(closeToken),
    }

  const parsed = parseDirectiveLine(trimmed)
  if (!parsed)
    return {
      diagnostics: trimmed.startsWith(':::')
        ? ['Malformed directive marker.']
        : [],
      token: null,
    }

  if (!isSupportedDirectiveName(parsed.name))
    return {
      diagnostics: [`Unknown directive "${parsed.name}".`],
      token: null,
    }

  if (parsed.unexpectedText)
    return {
      diagnostics: [getUnexpectedTextDiagnostic(`:::${parsed.name}`, parsed.unexpectedText)],
      token: null,
    }

  if (!isContainerName(parsed.name))
    return {
      diagnostics: [],
      token: null,
    }

  const definition = getDirectiveDefinition(parsed.name)
  if (!definition?.container)
    return {
      diagnostics: [],
      token: null,
    }

  if (!definition.supportsAttributes && parsed.rawAttributes)
    return {
      diagnostics: [`Directive "${parsed.name}" does not support attributes.`],
      token: null,
    }

  const openMarker = getOpenMarker(definition)
  const exactMatch = openMarker === trimmed
  const attributedMatch =
    definition.supportsAttributes &&
    (trimmed.startsWith(`${openMarker} `) ||
      trimmed.startsWith(`${openMarker}[`) ||
      trimmed.startsWith(`${openMarker}{`))

  if (!exactMatch && !attributedMatch)
    return {
      diagnostics: [],
      token: null,
    }

  const diagnostics = [
    ...parsed.warnings,
    ...(definition.openAttributes
      ? []
      : getUnknownAttributeWarnings(parsed.name, definition.allowedAttributes, parsed.attributes)),
    ...getLabelConflictDiagnostics(definition, parsed.label, parsed.attributes),
    ...(typeof parsed.attributes.icon === 'string'
      ? [normalizePayloadMarkdownIconRef(parsed.attributes.icon).warning].filter(
          (warning): warning is string => Boolean(warning),
        )
      : []),
    ...(definition.validateAttributes?.({
      name: parsed.name,
      attributes: parsed.attributes,
    }) ?? []),
  ]

  const token: LayoutToken = {
    name: parsed.name,
    type: 'vlLayoutToken',
    action: 'open',
    attributes: parsed.attributes,
    label: parsed.label,
    ...(parsed.rawLabel !== undefined ? { rawLabel: parsed.rawLabel } : {}),
  }

  return {
    diagnostics,
    token,
  }
}

/**
 * The wrapper leaf form of a definition (`leaf.wraps`), if it has one: a
 * `::name` line that stands for the container form around the next block.
 */
function getLeafWrapper(name: string): DirectiveLeafWrapperForm | undefined {
  const leaf = getDirectiveDefinition(name)?.leaf

  return leaf && 'wraps' in leaf ? leaf : undefined
}

/** The leaf line `::name…` read as its container marker `:::name…`. */
function toContainerLine(text: string): string {
  const trimmed = text.trimStart()

  return `${text.slice(0, text.length - trimmed.length)}:${trimmed}`
}

function parseMarkdownLine(text: string): LayoutToken | null {
  return parseMarkdownLineDetailed(text).token
}

export const layoutDirectiveRegistry = {
  all: directiveDefinitions,

  /** Close markers and the layout token action each produces. */
  closeMarkers: [...closeMarkers].map(([marker, token]) => ({ action: token.action, marker })),

  get: getDirectiveDefinition,

  /** Editor close-label text for a container directive (`endcard`, `endcol`, …). */
  getCloseLabel(name: string): string {
    return getDirectiveDefinition(name)?.container?.closeLabel ?? `end${name}`
  },

  getCloseMarkers: getDefinitionCloseMarkers,

  getLeafWrapper,

  getOpenMarker,

  getPublicDefinitions,

  isGridName(name: string | undefined): name is GridDirectiveName {
    return name !== undefined && gridDirectiveNames.includes(name)
  },

  isLeafDirectiveName(name: string): boolean {
    return leafDirectiveNames.includes(name)
  },

  isSupportedDirectiveName,

  leafDirectiveNames,

  parseMarkdownLine,

  parseMarkdownLineDetailed,

  receivesLayoutMarker,

  toContainerLine,
}

export type { GridDirectiveName, LayoutName, LayoutToken, MarkdownDirectiveName }
