import type { Element, ElementContent } from 'hast'
import type { ContainerDirective } from 'mdast-util-directive'

import { type IconEntry, parseIconEntries } from '../../icons/entries.js'
import { DIRECTIVE_BODY_CLASS } from '../../styles/directiveSurface.js'
import { makeDirectiveIconPlaceholder } from '../iconPlaceholder.js'
import { getDirectiveLabelOrAttribute } from '../labels.js'
import { findNearestLintFrame } from '../lint.js'
import {
  applyDirectivePalette,
  getPaletteRenderProperties,
  PALETTE_ATTRIBUTES,
  resolveIconPaletteName,
} from '../palette.js'
import { resolveDirectiveTheme } from '../themes.js'
import { defineDirective } from '../types.js'
import { getSafeHref, getUnsafeHrefWarnings } from '../urls.js'

export const CARD_BODY_CLASS_NAMES = DIRECTIVE_BODY_CLASS
export const CARD_TITLE_CLASS_NAMES =
  'not-prose mb-3 text-lg font-semibold tracking-tight text-(--tw-prose-headings)'
const CARD_TITLE_LINK_CLASS_NAMES =
  'rounded-sm transition-colors hover:text-[color:var(--pmd-accent-hover,color-mix(in_oklab,#67e8f9_calc(var(--pmd-scheme-dark,1)*100%),#155e75))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--pmd-accent,color-mix(in_oklab,#22d3ee_calc(var(--pmd-scheme-dark,1)*100%),#0e7490))]'
export const CARD_LINK_SCOPES = ['full', 'title'] as const
export const DEFAULT_CARD_LINK_SCOPE = 'full'

export type CardLinkScope = (typeof CARD_LINK_SCOPES)[number]

/** Editor-linter state of an open `cards` frame (set by the `cards` lint hook). */
export type CardsLintState = {
  hasHref: boolean
  linkScope?: string
}

const CARD_LINK_OVERRIDE_ATTRIBUTES = ['href', 'linkScope', 'newTab'] as const

export function isCardLinkScope(value: unknown): value is CardLinkScope {
  return typeof value === 'string' && CARD_LINK_SCOPES.includes(value as CardLinkScope)
}

function getAttribute(node: ContainerDirective, name: string): string | undefined {
  const value = node.attributes?.[name]

  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function getBooleanAttribute(node: ContainerDirective, name: string): boolean {
  const attributes = node.attributes as
    | null
    | Record<string, boolean | null | string | undefined>
    | undefined
  const value = attributes?.[name]

  if (value === true) return true
  if (typeof value !== 'string') return false

  return value === 'true'
}

function getLinkScope(node: ContainerDirective): CardLinkScope | undefined {
  const value = node.attributes?.linkScope

  if (typeof value !== 'string') return undefined

  return isCardLinkScope(value) ? value : DEFAULT_CARD_LINK_SCOPE
}

function getLinkProperties(href: string, newTab: boolean): Element['properties'] {
  return {
    href,
    ...(newTab
      ? {
          rel: ['noopener', 'noreferrer'],
          target: '_blank',
        }
      : {}),
  }
}

function makeTitle(title: string, href?: string, newTab = false): Element {
  const children: ElementContent[] = href
    ? [
        {
          type: 'element',
          children: [{ type: 'text', value: title }],
          properties: { ...getLinkProperties(href, newTab), className: [CARD_TITLE_LINK_CLASS_NAMES] },
          tagName: 'a',
        },
      ]
    : [{ type: 'text', value: title }]

  return {
    type: 'element',
    children,
    properties: {
      className: [CARD_TITLE_CLASS_NAMES],
      dataDirectiveTitle: 'card',
    },
    tagName: 'h3',
  }
}

function makeFullCardLink(href: string, title: string | undefined, newTab: boolean): Element {
  return {
    type: 'element',
    children: [],
    properties: {
      ...getLinkProperties(href, newTab),
      ariaLabel: title ? `Open ${title}` : 'Open card',
      className: [
        'not-prose absolute inset-0 z-10 rounded-[inherit] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--pmd-accent,color-mix(in_oklab,#22d3ee_calc(var(--pmd-scheme-dark,1)*100%),#0e7490))]',
      ],
      dataDirectiveLink: 'card',
    },
    tagName: 'a',
  }
}

/**
 * `icon` takes one icon or a comma-separated list; each entry may carry its
 * own palette (`@fa-brands/debian palette=debian`, see icons/entries.ts).
 */
function makeIcons(card: Element, icons: IconEntry[], hasEyebrow: boolean): Element {
  return {
    type: 'element',
    children: icons.map((icon) =>
      makeDirectiveIconPlaceholder(
        icon.ref,
        ['pmd-card__icon inline-flex size-5 text-current'],
        resolveIconPaletteName(card, icon),
      ),
    ),
    properties: {
      className: [
        'not-prose pmd-card__icons mb-3 flex flex-wrap items-center gap-2',
        // Clear of the eyebrow; its mb-2 collapses into this margin.
        ...(hasEyebrow ? ['mt-4'] : []),
      ],
    },
    tagName: 'div',
  }
}

function makeEyebrow(eyebrow: string): Element {
  return {
    type: 'element',
    children: [{ type: 'text', value: eyebrow }],
    properties: {
      // Muted relative to the body text rather than a fixed grey, so small
      // uppercase labels keep AA contrast on tinted or custom surfaces.
      className: ['not-prose mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-(--tw-prose-body)/80'],
      dataDirectiveEyebrow: 'card',
    },
    tagName: 'p',
  }
}

export const cardDirective = defineDirective({
  name: 'card',
  allowedAttributes: ['eyebrow', 'href', 'icon', 'linkScope', 'newTab', ...PALETTE_ATTRIBUTES, 'theme', 'title'],
  applyHast(node, config, { mergeClassNames }) {
    const title = typeof node.properties.dataTitle === 'string' ? node.properties.dataTitle : undefined
    // Re-validate at the hast stage: this is where the live <a href> is built.
    const href = getSafeHref(node.properties.dataHref)
    if (!href) delete node.properties.dataHref
    const linkScope =
      typeof node.properties.dataLinkScope === 'string' && isCardLinkScope(node.properties.dataLinkScope)
        ? node.properties.dataLinkScope
        : DEFAULT_CARD_LINK_SCOPE
    const newTab = node.properties.dataNewTab === 'true'
    const eyebrow =
      typeof node.properties.dataEyebrow === 'string' ? node.properties.dataEyebrow : undefined
    const { entries: icons } = parseIconEntries(
      typeof node.properties.dataIcon === 'string' ? node.properties.dataIcon : undefined,
    )
    const theme = resolveDirectiveTheme(
      'card',
      typeof node.properties.dataTheme === 'string' ? node.properties.dataTheme : undefined,
      config.themes,
    )
    const children = node.children

    node.properties.dataTheme = theme.name
    if (href) {
      node.properties.dataLinkScope = linkScope
      node.properties.dataNewTab = newTab ? 'true' : 'false'
    }
    node.properties.className = mergeClassNames(
      'my-6',
      href && linkScope === 'full'
        ? 'relative cursor-pointer transition-colors hover:border-[color:color-mix(in_oklab,rgb(255_255_255/0.15)_calc(var(--pmd-scheme-dark,1)*100%),rgb(0_0_0/0.2))] [&>[data-directive-title]]:transition-colors hover:[&>[data-directive-title]]:text-[color:var(--pmd-accent-hover,color-mix(in_oklab,#67e8f9_calc(var(--pmd-scheme-dark,1)*100%),#155e75))] [&_a:not([data-directive-link])]:relative [&_a:not([data-directive-link])]:z-20'
        : undefined,
      theme.hookClassName,
      theme.modifierClassName,
      theme.classes,
    )
    applyDirectivePalette(node, config)

    node.children = [
      ...(href && linkScope === 'full' ? [makeFullCardLink(href, title, newTab)] : []),
      ...(eyebrow ? [makeEyebrow(eyebrow)] : []),
      ...(icons.length > 0 ? [makeIcons(node, icons, Boolean(eyebrow))] : []),
      ...(title ? [makeTitle(title, href && linkScope === 'title' ? href : undefined, newTab)] : []),
      {
        type: 'element',
        children,
        properties: {
          className: [CARD_BODY_CLASS_NAMES],
          dataDirectiveBody: 'card',
        },
        tagName: 'div',
      },
    ]
  },
  attributeTypes: {
    href: { type: 'url' },
    icon: { type: 'icon' },
    iconPalette: { type: 'palette' },
    palette: { type: 'palette' },
  },
  attributeValues: {
    linkScope: CARD_LINK_SCOPES,
    newTab: ['true', 'false'],
  },
  container: {
    labelAttribute: 'title',
  },
  defaultAttributes: {
    linkScope: DEFAULT_CARD_LINK_SCOPE,
    newTab: 'false',
  },
  description: 'Card content block with optional title, eyebrow, and card link.',
  editor: {
    detail: 'Layout directive',
    label: 'Card',
    snippet: ':::card[${Title}]\n${Content}\n:::\n${}',
  },
  getMdastRenderProperties(node) {
    return {
      dataDirective: 'card',
      dataEyebrow: getAttribute(node, 'eyebrow'),
      dataHref: getSafeHref(getAttribute(node, 'href')),
      dataIcon: getAttribute(node, 'icon'),
      ...getPaletteRenderProperties(node),
      dataLinkScope: getLinkScope(node),
      dataNewTab: 'newTab' in (node.attributes ?? {})
        ? getBooleanAttribute(node, 'newTab') ? 'true' : 'false'
        : undefined,
      dataTheme: getAttribute(node, 'theme'),
      dataTitle: getDirectiveLabelOrAttribute(node, 'title'),
    }
  },
  kind: 'card',
  lint: {
    // Mirrors cards' validateMdast: a section-linked grid ignores card link overrides.
    open({ attributes, stack }) {
      const cards = findNearestLintFrame(stack, 'cards')?.state as CardsLintState | undefined
      const sectionLink = cards?.hasHref && (cards.linkScope === undefined || cards.linkScope === 'section')
      const overrides = CARD_LINK_OVERRIDE_ATTRIBUTES.some((name) =>
        Object.prototype.hasOwnProperty.call(attributes, name),
      )

      return sectionLink && overrides
        ? ['Directive "cards" with linkScope="section" ignores child "card" link overrides.']
        : []
    },
  },
  public: true,
  sanitize: {
    article: [
      'dataDirective',
      'dataEyebrow',
      'dataHref',
      'dataIcon',
      'dataIconPalette',
      'dataLinkScope',
      'dataNewTab',
      'dataPalette',
      'dataTheme',
      'dataTitle',
    ],
  },
  supportsAttributes: true,
  tagName: 'article',
  themeAttributes: {
    theme: 'card',
  },
  validateAttributes({ attributes }) {
    const warnings: string[] = [...getUnsafeHrefWarnings('card', attributes)]

    if (typeof attributes.linkScope === 'string' && !isCardLinkScope(attributes.linkScope))
      warnings.push(
        `Invalid card linkScope "${attributes.linkScope}". Falling back to "${DEFAULT_CARD_LINK_SCOPE}".`,
      )

    return warnings
  },
})
