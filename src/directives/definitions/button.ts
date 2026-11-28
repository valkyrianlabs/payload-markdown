import type { LeafDirective } from 'mdast-util-directive'

import type { MarkdownRenderConfig } from '../../types/core.js'
import type { DirectiveAttributes } from '../attributes.js'
import type { DirectiveMessageSink, LintMarkdownDirectivesOptions } from '../types.js'

import { getExtraIconWarnings, parseIconEntries } from '../../icons/entries.js'
import { normalizePayloadMarkdownIconRef } from '../../icons/refs.js'
import { collectPaletteNames, getUnknownPaletteWarning } from '../../palettes/diagnostics.js'
import { getUnknownAttributeWarnings } from '../attributeDiagnostics.js'
import { parseLeafDirectiveLine } from '../leafSyntax.js'
import { getIconLintDiagnostics, getPaletteLintDiagnostics } from '../lint.js'
import { applyDirectivePalette } from '../palette.js'
import { defineDirective } from '../types.js'
import { getSafeHref, getUnsafeHrefWarnings } from '../urls.js'

export const BUTTON_VARIANTS = ['primary', 'secondary', 'outline', 'ghost', 'link'] as const
export const BUTTON_SIZES = ['sm', 'md', 'lg'] as const
export const BUTTON_ICON_POSITIONS = ['left', 'right'] as const
export const BUTTON_ALLOWED_ATTRIBUTES = [
  'ariaLabel',
  'href',
  'icon',
  'iconPalette',
  'iconPosition',
  'newTab',
  'palette',
  'size',
  'variant',
] as const

export const DEFAULT_BUTTON_VARIANT = 'primary'
export const DEFAULT_BUTTON_SIZE = 'md'
export const DEFAULT_BUTTON_ICON_POSITION = 'left'

export type ButtonVariant = (typeof BUTTON_VARIANTS)[number]
export type ButtonSize = (typeof BUTTON_SIZES)[number]
export type ButtonIconPosition = (typeof BUTTON_ICON_POSITIONS)[number]

export function isButtonVariant(value: unknown): value is ButtonVariant {
  return typeof value === 'string' && BUTTON_VARIANTS.includes(value as ButtonVariant)
}

export function isButtonSize(value: unknown): value is ButtonSize {
  return typeof value === 'string' && BUTTON_SIZES.includes(value as ButtonSize)
}

export function isButtonIconPosition(value: unknown): value is ButtonIconPosition {
  return typeof value === 'string' && BUTTON_ICON_POSITIONS.includes(value as ButtonIconPosition)
}

function validateButtonAttributes(attributes: DirectiveAttributes): string[] {
  const warnings: string[] = getUnknownAttributeWarnings(
    'button',
    BUTTON_ALLOWED_ATTRIBUTES,
    attributes,
  )

  if (typeof attributes.variant === 'string' && !isButtonVariant(attributes.variant))
    warnings.push(
      `Invalid button variant "${attributes.variant}". Falling back to "${DEFAULT_BUTTON_VARIANT}".`,
    )

  if (typeof attributes.size === 'string' && !isButtonSize(attributes.size))
    warnings.push(
      `Invalid button size "${attributes.size}". Falling back to "${DEFAULT_BUTTON_SIZE}".`,
    )

  if (
    typeof attributes.iconPosition === 'string' &&
    !isButtonIconPosition(attributes.iconPosition)
  )
    warnings.push(
      `Invalid button iconPosition "${attributes.iconPosition}". Falling back to "${DEFAULT_BUTTON_ICON_POSITION}".`,
    )

  if (typeof attributes.href !== 'string' || !attributes.href.trim())
    warnings.push('Directive "button" requires an href attribute.')
  else warnings.push(...getUnsafeHrefWarnings('button', attributes))

  return warnings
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

function makeIconPlaceholder(icon: string, iconPosition: 'left' | 'right', palette?: string) {
  const normalized = normalizePayloadMarkdownIconRef(icon)
  const iconKey = normalized.icon?.key ?? icon

  return {
    type: 'element' as const,
    children: [],
    properties: {
      ariaHidden: 'true',
      className: [
        'pmd-button__icon',
        `pmd-button__icon--${iconPosition}`,
      ],
      dataPmdIcon: iconKey,
      ...(palette ? { dataPmdIconPalette: palette } : {}),
      dataPmdIconRef: icon,
      focusable: 'false',
    },
    tagName: 'span',
  }
}

/** Builds the `::button` leaf (the renderer side of `leaf.build`). */
export function makeButtonDirective(
  line: string,
  file: DirectiveMessageSink,
  config: MarkdownRenderConfig,
): LeafDirective | undefined {
  const parsed = parseLeafDirectiveLine(line, 'button')
  if (!parsed) return undefined

  const attributes = parsed.attributes
  const label = parsed.label.trim()
  const href = getSafeHref(getAttribute(attributes, 'href'))
  const variant = isButtonVariant(attributes.variant) ? attributes.variant : DEFAULT_BUTTON_VARIANT
  const size = isButtonSize(attributes.size) ? attributes.size : DEFAULT_BUTTON_SIZE
  const iconPosition = isButtonIconPosition(attributes.iconPosition)
    ? attributes.iconPosition
    : DEFAULT_BUTTON_ICON_POSITION
  // A button shows one icon; it may carry its own palette (`@pack/name palette=x`).
  const iconEntries = parseIconEntries(getAttribute(attributes, 'icon'))
  const [iconEntry] = iconEntries.entries
  const icon = iconEntry?.ref
  const palette = getAttribute(attributes, 'palette')
  const iconPalette = iconEntry?.palette ?? getAttribute(attributes, 'iconPalette') ?? palette
  const ariaLabel = getAttribute(attributes, 'ariaLabel')
  const newTab = getBooleanAttribute(attributes, 'newTab')

  for (const warning of parsed.warnings) file.message(warning)
  for (const warning of validateButtonAttributes(attributes)) file.message(warning)

  if (icon) {
    const normalized = normalizePayloadMarkdownIconRef(icon)
    if (normalized.warning) file.message(normalized.warning)
  }

  for (const warning of [...iconEntries.warnings, ...getExtraIconWarnings('button', iconEntries.entries)])
    file.message(warning)

  for (const name of collectPaletteNames(BUTTON_ALLOWED_ATTRIBUTES, attributes)) {
    const warning = getUnknownPaletteWarning(name, 'button', config)
    if (warning) file.message(warning)
  }

  if (!label && !ariaLabel) file.message('Icon-only button requires an ariaLabel attribute.')

  const hChildren = [
    ...(icon && iconPosition === 'left' ? [makeIconPlaceholder(icon, iconPosition, iconPalette)] : []),
    ...(label
      ? [
          {
            type: 'text' as const,
            value: label,
          },
        ]
      : []),
    ...(icon && iconPosition === 'right' ? [makeIconPlaceholder(icon, iconPosition, iconPalette)] : []),
  ]

  return {
    name: 'button',
    type: 'leafDirective',
    attributes: Object.fromEntries(
      Object.entries(attributes).map(([key, value]) => [key, String(value)]),
    ),
    children: label ? [{ type: 'text', value: label }] : [],
    data: {
      hChildren,
      hName: 'a',
      hProperties: {
        ...(ariaLabel ? { ariaLabel } : {}),
        className: [
          'pmd-button',
          `pmd-button--${variant}`,
          `pmd-button--${size}`,
        ],
        dataButton: '',
        dataDirective: 'button',
        dataIconPalette: getAttribute(attributes, 'iconPalette'),
        dataIconPosition: icon ? iconPosition : undefined,
        dataPalette: palette,
        dataSize: size,
        dataVariant: variant,
        href,
        ...(newTab
          ? {
              rel: 'noopener noreferrer',
              target: '_blank',
            }
          : {}),
      },
    },
  }
}

/** Editor diagnostics for a `::button` line (the editor side of `leaf.lint`). */
function lintButtonLine(text: string, options: LintMarkdownDirectivesOptions): string[] {
  const parsed = parseLeafDirectiveLine(text, 'button')
  if (!parsed) return []

  const diagnostics = [...parsed.warnings, ...validateButtonAttributes(parsed.attributes)]
  const icon = parsed.attributes.icon
  const [iconEntry] = typeof icon === 'string' ? parseIconEntries(icon).entries : []

  if (iconEntry) {
    const normalized = normalizePayloadMarkdownIconRef(iconEntry.ref)
    if (normalized.warning) diagnostics.push(normalized.warning)
  }

  if (!parsed.label.trim() && typeof parsed.attributes.ariaLabel !== 'string')
    diagnostics.push('Icon-only button requires an ariaLabel attribute.')

  return [
    ...diagnostics,
    ...getIconLintDiagnostics('button', icon, options),
    ...getPaletteLintDiagnostics('button', BUTTON_ALLOWED_ATTRIBUTES, parsed.attributes, options),
  ]
}

export const buttonDirective = defineDirective({
  name: 'button',
  allowedAttributes: BUTTON_ALLOWED_ATTRIBUTES,
  applyHast(node, config, { mergeClassNames }) {
    const variant = isButtonVariant(node.properties.dataVariant)
      ? node.properties.dataVariant
      : DEFAULT_BUTTON_VARIANT
    const size = isButtonSize(node.properties.dataSize) ? node.properties.dataSize : DEFAULT_BUTTON_SIZE
    // The sanitizer strips classes on links, so icon-only is read from the
    // content: no label text, only the icon.
    const iconOnly =
      node.children.length > 0 &&
      node.children.every((child) => child.type === 'element' || (child.type === 'text' && !child.value.trim()))

    node.properties.dataVariant = variant
    node.properties.dataSize = size
    node.properties.className = mergeClassNames(
      'pmd-button',
      `pmd-button--${variant}`,
      `pmd-button--${size}`,
      iconOnly ? 'pmd-button--icon-only' : undefined,
    )
    applyDirectivePalette(node, config, 'button')
  },
  attributeTypes: {
    href: { type: 'url' },
    icon: { type: 'icon' },
    iconPalette: { type: 'palette' },
    palette: { type: 'palette' },
  },
  attributeValues: {
    iconPosition: BUTTON_ICON_POSITIONS,
    newTab: ['true', 'false'],
    size: BUTTON_SIZES,
    variant: BUTTON_VARIANTS,
  },
  defaultAttributes: {
    iconPosition: DEFAULT_BUTTON_ICON_POSITION,
    newTab: 'false',
    size: DEFAULT_BUTTON_SIZE,
    variant: DEFAULT_BUTTON_VARIANT,
  },
  description: 'Link button with optional icon, variant, size, and new-tab behavior.',
  editor: {
    detail: 'Button leaf directive',
    label: '::button',
    snippet: '::button[${Label}]{\n  href="${/docs}"\n  variant="${primary}"\n}\n${}',
    snippets: [
      {
        detail: 'Button snippet variant; inserts canonical ::button',
        label: '::button_icon',
        snippet:
          '::button[${Label}]{\n  href="${/docs}"\n  variant="${primary}"\n  icon="${@fa-duotone/book-open}"\n}\n${}',
      },
      {
        detail: 'Button snippet variant; inserts canonical ::button',
        label: '::button_full',
        snippet:
          '::button[${Label}]{\n  href="${/docs}"\n  variant="${primary}"\n  size="${md}"\n  icon="${@fa-duotone/book-open}"\n  iconPosition="${left}"\n  newTab=${false}\n  ariaLabel="${}"\n}',
      },
    ],
  },
  kind: 'button',
  leaf: {
    build: (line, sink, config) => makeButtonDirective(line, sink, config),
    lint: (line, options) => lintButtonLine(line, options),
    // applyHast sets the variant classes and the palette on the link.
    marker: true,
  },
  public: true,
  sanitize: {
    a: [
      'ariaLabel',
      'className',
      'dataButton',
      'dataDirective',
      'dataIconPalette',
      'dataIconPosition',
      'dataPalette',
      'dataSize',
      'dataVariant',
      'href',
      'rel',
      'target',
    ],
    // The icon placeholder (resolved after sanitizing by rehypeResolveIcons).
    span: ['className', 'dataPmdIcon', 'dataPmdIconPalette', 'dataPmdIconRef', 'focusable'],
  },
  supportsAttributes: true,
  tagName: 'a',
  validateAttributes: ({ attributes }) => validateButtonAttributes(attributes),
})
