import type { Element, ElementContent } from 'hast'
import type { ContainerDirective } from 'mdast-util-directive'

import type { LayoutDirectiveDefinition } from '../types.js'
import type { TabsLintState } from './tab.js'

import { DIRECTIVE_BODY_CLASS, DIRECTIVE_SURFACE_DIVIDER_CLASS } from '../../styles/directiveSurface.js'
import { applyDirectivePalette, getPaletteRenderProperties } from '../palette.js'
import { resolveDirectiveTheme } from '../themes.js'
import { defineDirective } from '../types.js'
import {
  getTabLabel as getTabDirectiveLabel,
  getTabRawValue,
  getTabValue,
  resolveTabsDefault,
  slugTabValue,
  toTabSlug,
} from './tab.js'

type TabModel = {
  disabled: boolean
  label: string
  node: Element
  panelId: string
  themeName?: string
  triggerId: string
  value: string
}

function isContainerDirective(node: unknown): node is ContainerDirective {
  return Boolean(
    node &&
      typeof node === 'object' &&
      'type' in node &&
      (node as { type?: string }).type === 'containerDirective',
  )
}

function isTabElement(node: ElementContent): node is Element {
  return node.type === 'element' && node.properties?.dataVlLayout === 'tab'
}

function getStringProperty(
  properties: Element['properties'] | undefined,
  name: string,
): string | undefined {
  const value = properties?.[name]

  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function getBooleanProperty(properties: Element['properties'] | undefined, name: string): boolean {
  const value = properties?.[name]

  return value === true || value === 'true'
}

function getTabLabel(node: Element, index: number): string {
  return (
    getStringProperty(node.properties, 'dataLabel') ??
    getStringProperty(node.properties, 'dataValue') ??
    `Tab ${index + 1}`
  )
}

function getRequestedDefault(node: Element): string | undefined {
  return getStringProperty(node.properties, 'dataDefault')
}

function makeUniqueValue(rawValue: string, index: number, seen: Map<string, number>): string {
  const base = slugTabValue(rawValue, index)
  const count = seen.get(base) ?? 0
  seen.set(base, count + 1)

  return count === 0 ? base : `${base}-${count}`
}

function collectTabs(
  node: Element,
  reserveIds: (bases: string[]) => string[],
): TabModel[] {
  const seen = new Map<string, number>()

  return node.children.filter(isTabElement).map((child, index) => {
    const rawValue = getStringProperty(child.properties, 'dataValue') ?? `tab-${index + 1}`
    const value = makeUniqueValue(rawValue, index, seen)
    // Ids are unique per render: a second identical tabs block (or a heading
    // such as "Tabs panel npm") pushes these ids to a -n suffix.
    const [panelId, triggerId] = reserveIds([`tabs-panel-${value}`, `tabs-trigger-${value}`])

    return {
      disabled: getBooleanProperty(child.properties, 'dataDisabled'),
      label: getTabLabel(child, index),
      node: child,
      panelId,
      themeName: getStringProperty(child.properties, 'dataTheme'),
      triggerId,
      value,
    }
  })
}

function makeTabTrigger(tab: TabModel, active: boolean): Element {
  const className = [
    'vl-md-tabs-trigger',
    active ? 'vl-md-tabs-trigger--active' : undefined,
    // Inactive labels stay at 75% of the text colour: enough for AA contrast in
    // both colour schemes while still reading as secondary.
    'rounded-lg px-3 py-2 text-sm font-medium text-current/75 transition-colors hover:bg-[color:color-mix(in_oklab,rgb(255_255_255/0.05)_calc(var(--pmd-scheme-dark,1)*100%),rgb(0_0_0/0.04))] hover:text-current aria-selected:bg-[color:color-mix(in_oklab,rgb(255_255_255/0.1)_calc(var(--pmd-scheme-dark,1)*100%),rgb(0_0_0/0.06))] aria-selected:text-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_oklab,rgb(255_255_255/0.25)_calc(var(--pmd-scheme-dark,1)*100%),rgb(0_0_0/0.2))] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent',
  ].filter((value): value is string => Boolean(value))

  return {
    type: 'element',
    children: [{ type: 'text', value: tab.label }],
    properties: {
      id: tab.triggerId,
      type: 'button',
      ariaControls: [tab.panelId],
      ariaSelected: active ? 'true' : 'false',
      className,
      dataTabTrigger: '',
      dataTabValue: tab.value,
      disabled: tab.disabled || undefined,
      role: 'tab',
      tabIndex: active ? 0 : -1,
    },
    tagName: 'button',
  }
}

function makeTabPanel(
  tab: TabModel,
  active: boolean,
  config: Parameters<NonNullable<LayoutDirectiveDefinition['applyHast']>>[1],
  mergeClassNames: Parameters<NonNullable<LayoutDirectiveDefinition['applyHast']>>[2]['mergeClassNames'],
  fallbackThemeName?: string,
): Element {
  const theme = resolveDirectiveTheme('tab', tab.themeName ?? fallbackThemeName, config.themes)

  return {
    type: 'element',
    children: tab.node.children,
    properties: {
      id: tab.panelId,
      ariaLabelledby: tab.triggerId,
      className: mergeClassNames(
        'vl-md-tabs-panel',
        theme.hookClassName,
        theme.modifierClassName,
        theme.classes,
        DIRECTIVE_BODY_CLASS,
        // A panel holding only a code block shows just the code block.
        'has-[>pre:only-child]:border-0 has-[>pre:only-child]:bg-transparent has-[>pre:only-child]:p-0 has-[>pre:only-child]:shadow-none',
      ),
      dataTabPanel: '',
      dataTabValue: tab.value,
      dataTheme: theme.name,
      hidden: active ? undefined : true,
      role: 'tabpanel',
      tabIndex: 0,
    },
    tagName: 'div',
  }
}

function makeTabList(tabs: TabModel[], activeValue: string): Element {
  return {
    type: 'element',
    children: tabs.map((tab) => makeTabTrigger(tab, tab.value === activeValue)),
    properties: {
      className: [`not-prose vl-md-tabs-list flex flex-wrap gap-1 border-b ${DIRECTIVE_SURFACE_DIVIDER_CLASS} pb-2`],
      dataTabsList: '',
      role: 'tablist',
    },
    tagName: 'div',
  }
}

function findActiveTab(tabs: TabModel[], requestedDefault?: string): TabModel | undefined {
  // remarkLayoutDirectives already resolved authored defaults to a tab value.
  const requested = requestedDefault ? toTabSlug(requestedDefault) || undefined : undefined
  const requestedMatch = requested
    ? tabs.find((tab) => tab.value === requested && !tab.disabled) ??
      tabs.find((tab) => tab.value === requested)
    : undefined

  return requestedMatch ?? tabs.find((tab) => !tab.disabled) ?? tabs[0]
}

function getTabsDefaultCandidates(node: ContainerDirective) {
  return getDirectTabDirectives(node).map((tab, index) => ({
    label: getTabDirectiveLabel(tab, index),
    raw: getTabRawValue(tab.attributes),
    value: getTabValue(tab, index),
  }))
}

/**
 * The `sync` key of a tabs block: tab sets with the same key switch together
 * on the client. A bare `sync` reaches the compiled tree as "true", so that
 * value is no key either (the editor linter reads it the same way).
 */
export function getTabsSyncKey(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined

  const key = value.trim()

  return key && key !== 'true' ? key : undefined
}

export const INVALID_TABS_SYNC_CODE = 'invalid-tabs-sync'

/** The spec's `tabs.sync`. */
export const TABS_SYNC_SPEC_RULES = [
  'sync="key" marks a tabs block with data-tabs-sync="key" (trimmed, as written). With the client component, activating a tab switches every other tabs block on the page with the same key to the tab with the same value, when it has one that is not disabled, and stores the value in localStorage under "payload-markdown:tabs-sync:<key>"; stored values are applied on load. Without scripting each block shows its default.',
  'An empty or bare sync is invalid-tabs-sync and ignored.',
]

const INVALID_TABS_SYNC_MESSAGE = 'Tabs sync needs a non-empty key, for example sync="os"; the attribute is ignored.'

/** `invalid-tabs-sync` for a `sync` without a key (mdast and lint-token attributes alike). */
function getInvalidTabsSync(attributes: null | Record<string, unknown> | undefined) {
  const value = attributes?.sync
  if (value === undefined || value === null) return []

  return getTabsSyncKey(value === true ? 'true' : value)
    ? []
    : [{ code: INVALID_TABS_SYNC_CODE, message: INVALID_TABS_SYNC_MESSAGE }]
}

function getDirectTabDirectives(node: ContainerDirective): ContainerDirective[] {
  return node.children.filter(
    (child): child is ContainerDirective => isContainerDirective(child) && child.name === 'tab',
  )
}

export const tabsDirective = defineDirective({
  name: 'tabs',
  allowedAttributes: ['default', 'palette', 'tabTheme', 'theme', 'sync'],
  applyHast(node, config, { mergeClassNames, reserveIds }) {
    const tabs = collectTabs(node, reserveIds)
    const activeTab = findActiveTab(tabs, getRequestedDefault(node))
    const theme = resolveDirectiveTheme(
      'tabs',
      typeof node.properties.dataTheme === 'string' ? node.properties.dataTheme : undefined,
      config.themes,
    )
    const tabTheme =
      typeof node.properties.dataTabTheme === 'string' ? node.properties.dataTabTheme : undefined

    node.properties.dataTheme = theme.name
    node.properties.dataDefault = activeTab?.value
    applyDirectivePalette(node, config)
    node.properties.className = mergeClassNames(
      theme.hookClassName,
      theme.modifierClassName,
      theme.classes,
    )

    if (!activeTab) {
      node.children = [
        {
          type: 'element',
          children: [{ type: 'text', value: 'No tabs configured.' }],
          properties: {
            className: ['not-prose text-sm text-(--tw-prose-body)/80'],
          },
          tagName: 'p',
        },
      ]
      return
    }

    node.children = [
      makeTabList(tabs, activeTab.value),
      ...tabs.map((tab) =>
        makeTabPanel(tab, tab.value === activeTab.value, config, mergeClassNames, tabTheme),
      ),
    ]
  },
  attributeTypes: {
    palette: { type: 'palette' },
  },
  container: {},
  description: 'Accessible tabbed content block with server-rendered panels.',
  editor: {
    detail: 'Tabs directive',
    label: 'Tabs',
    snippet:
      ':::tabs{\n  default="${pnpm}"\n}\n\n:::tab[${pnpm}]{\n  value="${pnpm}"\n}\n```bash\npnpm add ${package-name}\n```\n:::\n\n:::tab[${npm}]{\n  value="${npm}"\n}\n```bash\nnpm install ${package-name}\n```\n:::\n\n:::\n${}',
  },
  getMdastRenderProperties(node) {
    const requestedDefault =
      typeof node.attributes?.default === 'string' ? node.attributes.default : undefined

    return {
      ...getPaletteRenderProperties(node),
      dataDefault: requestedDefault
        ? (resolveTabsDefault(requestedDefault, getTabsDefaultCandidates(node)) ?? requestedDefault)
        : undefined,
      dataDirective: 'tabs',
      dataTabTheme:
        typeof node.attributes?.tabTheme === 'string' ? node.attributes.tabTheme : undefined,
      dataTheme: typeof node.attributes?.theme === 'string' ? node.attributes.theme : 'default',
      // Left out without a key, so a tabs block without sync is unchanged.
      dataTabsSync: getTabsSyncKey(node.attributes?.sync),
    }
  },
  kind: 'tabs',
  lint: {
    // Mirrors validateMdast below; the tab hooks fill the state.
    close(frame) {
      const tabs = (frame.state ?? {}) as TabsLintState
      const diagnostics: string[] = []
      const tabValues = tabs.tabValues ?? new Map<string, number>()

      if (!tabs.tabCount) diagnostics.push('Directive "tabs" has no child "tab" directives.')

      for (const [value, count] of tabValues)
        if (count > 1) diagnostics.push(`Duplicate tab value "${value}" in "tabs".`)

      if (tabs.defaultValue && !resolveTabsDefault(tabs.defaultValue, tabs.tabCandidates ?? []))
        diagnostics.push(`Invalid tabs default "${tabs.defaultValue}". Falling back to the first tab.`)

      return diagnostics
    },
    open({ attributes, frame }) {
      const state: TabsLintState = {
        defaultValue: typeof attributes.default === 'string' ? attributes.default : undefined,
        tabCount: 0,
        tabValues: new Map<string, number>(),
      }

      frame.state = state
      return getInvalidTabsSync(attributes)
    },
  },
  public: true,
  sanitize: {
    section: ['dataDefault', 'dataDirective', 'dataIconPalette', 'dataPalette', 'dataTabTheme', 'dataTheme', 'dataTabsSync'],
  },
  supportsAttributes: true,
  tagName: 'section',
  themeAttributes: {
    tabTheme: 'tab',
    theme: 'tabs',
  },
  transformMdast(node) {
    getDirectTabDirectives(node).forEach((tab, index) => {
      const data = (tab.data ??= {})
      data.vlTabIndex = index
    })
  },
  validateMdast(node) {
    const warnings: Array<{ code: string; message: string } | string> = [...getInvalidTabsSync(node.attributes)]
    const tabs = getDirectTabDirectives(node)
    const values = new Map<string, number>()

    if (tabs.length === 0) warnings.push('Directive "tabs" has no child "tab" directives.')

    tabs.forEach((tab, index) => {
      const value = getTabValue(tab, index)
      values.set(value, (values.get(value) ?? 0) + 1)
    })

    for (const [value, count] of values)
      if (count > 1) warnings.push(`Duplicate tab value "${value}" in "tabs".`)

    if (
      typeof node.attributes?.default === 'string' &&
      !resolveTabsDefault(node.attributes.default, getTabsDefaultCandidates(node))
    )
      warnings.push(`Invalid tabs default "${node.attributes.default}". Falling back to the first tab.`)

    return warnings
  },
})
