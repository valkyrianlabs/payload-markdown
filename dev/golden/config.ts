import type { LintMarkdownDirectivesOptions } from '../../src/directives/diagnostics'
import type { MarkdownEditorDirectiveConfig } from '../../src/editor/directiveConfig'
import type { MarkdownRenderConfig } from '../../src/types/core'

/**
 * The "configured" golden render: custom themes in every group (one group
 * without the built-ins, one theme named like a callout variant), custom
 * palettes, an icon pack from tests/fixtures/icons, non-default code and
 * layout options.
 */
export const GOLDEN_RENDER_CONFIG: MarkdownRenderConfig = {
  className: 'golden-markdown',
  code: { enhanced: true, fullBleed: true, lineNumbers: false, shikiTheme: 'github-light' },
  columnClassName: 'golden-column',
  directives: { presets: { flags: { attributes: { kind: 'options', layout: 'list' }, use: 'docs-table' } } },
  docs: {
    kinds: {
      options: { fields: { summary: { label: 'What it does' } } },
      permissions: { columns: ['name', 'scope', 'summary'], entry: 'permission', fields: { scope: { render: 'code' } } },
    },
  },
  icons: {
    baseDir: 'tests/fixtures/icons',
    packs: [
      { alias: 'fa-duotone', path: 'fa-duotone' },
      { alias: 'brand', path: 'brand' },
    ],
  },
  palettes: [
    { name: 'ocean', background: '#e0f2fe', border: '#0284c7', color: '#0369a1', dark: { color: '#7dd3fc' } },
    { name: 'forest', accent: '#15803d', color: '#166534', secondaryColor: '#86efac', secondaryOpacity: 0.5 },
  ],
  sectionClassName: 'golden-section',
  themes: {
    callout: [
      { name: 'brand', classes: 'golden-callout-brand' },
      { name: 'danger', classes: 'golden-callout-danger' },
    ],
    card: { extendDefaults: false, items: [{ name: 'flat', classes: 'golden-card-flat' }] },
    cards: [{ name: 'dense', classes: 'golden-cards-dense grid gap-1' }],
    cell: [{ name: 'boxed', classes: 'golden-cell-boxed' }],
    columns: [{ name: 'wide', classes: 'golden-columns-wide grid gap-10' }],
    details: [{ name: 'plain', classes: 'golden-details-plain' }],
    docsTable: [{ name: 'panel', classes: 'golden-docs-table-panel' }],
    entry: [{ name: 'muted', classes: 'golden-entry-muted' }],
    section: [{ name: 'default', classes: 'golden-section-default-override' }],
    steps: [{ name: 'timeline', classes: 'golden-steps-timeline' }],
    tab: [{ name: 'bare', classes: 'golden-tab-bare' }],
    tabs: { extendDefaults: true, items: [{ name: 'segmented', classes: 'golden-tabs-segmented' }] },
    toc: [{ name: 'rail', classes: 'golden-toc-rail' }],
  },
}

export const GOLDEN_LINT_OPTIONS: LintMarkdownDirectivesOptions = {
  directives: GOLDEN_RENDER_CONFIG.directives,
  docs: GOLDEN_RENDER_CONFIG.docs,
  iconPacks: ['fa-duotone', 'brand'],
  palettes: ['ocean', 'forest', 'sky', 'emerald'],
  themes: GOLDEN_RENDER_CONFIG.themes,
}

export const GOLDEN_EDITOR_CONFIG: MarkdownEditorDirectiveConfig = {
  directives: GOLDEN_RENDER_CONFIG.directives,
  docs: GOLDEN_RENDER_CONFIG.docs,
  iconPacks: ['fa-duotone', 'brand'],
  palettes: ['ocean', 'forest'],
  themes: GOLDEN_RENDER_CONFIG.themes,
}
