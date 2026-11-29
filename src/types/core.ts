import type { JSX, ReactNode } from 'react'

import type { PayloadMarkdownSettingsSource } from '../runtime/index.js'

export type MarkdownRendererScope = 'blocks' | 'field'

/**
 * Options that control how fenced code blocks are rendered inside markdown content.
 *
 * By default, code blocks use the plugin's enhanced rendering mode:
 * - `enhancedCodeBlocks` defaults to `true`
 * - `lineNumbers` defaults to `true`
 * - `theme` defaults to `'github-dark'`
 *
 * When enhanced rendering is enabled, the plugin applies its normalized code block
 * pipeline on top of Shiki output. This includes layout cleanup, background
 * normalization, and support for features like line numbers.
 *
 * When enhanced rendering is disabled, code blocks are rendered closer to raw
 * Shiki output and plugin-specific enhancements are bypassed.
 *
 * These options are passed through the markdown rendering pipeline and primarily
 * affect Shiki-rendered code fences.
 */
export type RenderMarkdownOptions = {
  /**
   * Whether to apply the plugin's enhanced code block rendering pipeline.
   *
   * Defaults to `true`.
   *
   * When enabled, the renderer performs structural and visual normalization on
   * Shiki output to produce a consistent, content-focused appearance.
   *
   * When disabled, code blocks are rendered closer to raw Shiki output.
   */
  enhancedCodeBlocks?: boolean

  /**
   * An optional list of language identifiers to load for Shiki syntax highlighting.
   *
   * By default, the plugin loads a core set of popular languages. You can replace
   * that set entirely or extend it using spread syntax:
   *
   * ```ts
   * options: {
   *   langs: [...DEFAULT_CODE_LANGS, 'latex']
   * }
   * ```
   */
  langs?: string[]

  /**
   * Whether to show line numbers for fenced code blocks.
   *
   * Defaults to `true` when `enhancedCodeBlocks` is enabled.
   *
   * Line numbers require the enhanced rendering pipeline and are automatically
   * disabled when `enhancedCodeBlocks` is set to `false`.
   */
  lineNumbers?: boolean

  /**
   * The Shiki theme to use for syntax highlighting.
   *
   * Defaults to `'github-dark'`.
   *
   * The plugin's enhanced renderer is tuned around its default theme. When using a
   * non-default theme:
   *
   * - `enhancedCodeBlocks: true` opts into the plugin's normalized rendering pipeline
   * - `enhancedCodeBlocks: false` preserves the theme's native appearance more closely
   *
   * This allows you to choose between a more controlled presentation and a more
   * theme-faithful rendering mode.
   */
  theme?: string
}

export type MarkdownCodeConfig = {
  /**
   * Whether to apply the plugin's enhanced code block rendering pipeline.
   */
  enhanced?: boolean

  /**
   * Whether fenced code blocks should extend beyond the normal content width
   * on larger screens.
   */
  fullBleed?: boolean

  /**
   * Optional list of language identifiers to load for Shiki syntax highlighting.
   */
  langs?: string[]

  /**
   * Whether to show line numbers for fenced code blocks.
   */
  lineNumbers?: boolean

  /**
   * The Shiki theme to use for syntax highlighting.
   */
  shikiTheme?: string
}

export type MarkdownDirectiveTheme = {
  classes: string
  label?: string
  name: string
}

export type MarkdownDirectiveThemeGroup = {
  extendDefaults?: boolean
  items?: MarkdownDirectiveTheme[]
} | MarkdownDirectiveTheme[]

export type MarkdownDirectiveThemes = {
  callout?: MarkdownDirectiveThemeGroup
  card?: MarkdownDirectiveThemeGroup
  cards?: MarkdownDirectiveThemeGroup
  cell?: MarkdownDirectiveThemeGroup
  columns?: MarkdownDirectiveThemeGroup
  details?: MarkdownDirectiveThemeGroup
  /** `:::docs-table` wrappers. */
  docsTable?: MarkdownDirectiveThemeGroup
  /** Standalone `:::entry` blocks and the entries of `layout="list"` tables. */
  entry?: MarkdownDirectiveThemeGroup
  /** `:::exchange` wrappers (request and response panes). */
  exchange?: MarkdownDirectiveThemeGroup
  /** `:::index` lists of reference entries. */
  index?: MarkdownDirectiveThemeGroup
  /** `:::related` link cards. */
  related?: MarkdownDirectiveThemeGroup
  section?: MarkdownDirectiveThemeGroup
  steps?: MarkdownDirectiveThemeGroup
  tab?: MarkdownDirectiveThemeGroup
  tabs?: MarkdownDirectiveThemeGroup
  toc?: MarkdownDirectiveThemeGroup
}

/**
 * Colours a palette sets. Each value is a CSS colour: hex, a colour function
 * with numeric arguments (`rgb()`, `hsl()`, `oklch()`, …), a named colour,
 * `currentColor`, `transparent`, or a `var(--token)` reference to a host
 * design token. Anything else is rejected.
 */
export type MarkdownPaletteColors = {
  /** Links, hovered titles and focus rings inside a directive (`--pmd-accent`). */
  accent?: string
  /** Surface of a directive that uses the palette (`--pmd-surface`). */
  background?: string
  /** Border of a directive that uses the palette (`--pmd-border`). */
  border?: string
  /** Icon colour (and duotone primary layer); the label colour of a button. */
  color?: string
  /** Duotone secondary layer; defaults to `color`. */
  secondaryColor?: string
}

/**
 * A named colour theme, referenced from Markdown with `palette="name"` on a
 * directive or `@pack/icon palette=name` on an icon. Palettes only set
 * colours: they compose with the structural directive `theme`.
 */
export type MarkdownPalette = {
  /** Dark-scheme overrides; unset colours keep the light value. */
  dark?: MarkdownPaletteColors
  /** Display name for editors and agents. */
  label?: string
  /** Stable identifier used in Markdown: lowercase letters, digits and dashes. */
  name: string
  /** Opacity of the duotone secondary layer, 0–1 (default: the icon's own, 0.4 for Font Awesome). */
  secondaryOpacity?: number
} & MarkdownPaletteColors

/**
 * Palettes for a scope. An array adds to (and overrides by name) the built-in
 * palettes; `extendDefaults: false` drops the built-ins.
 */
export type MarkdownPalettes =
  | {
      extendDefaults?: boolean
      items?: MarkdownPalette[]
    }
  | MarkdownPalette[]

export type PayloadMarkdownIconPack = {
  alias: string
  path: string
}

export type PayloadMarkdownIconsConfig = {
  baseDir: string
  packs: PayloadMarkdownIconPack[]
}

/**
 * The result of compiling markdown into sanitized HTML.
 */
export type RenderMarkdownResult = {
  /**
   * Fatal compilation errors. When this is non-empty, `html` is the generic
   * failure placeholder rather than rendered content. `compileMarkdown`
   * always sets it (empty when rendering succeeded).
   */
  errors?: string[]

  /**
   * The rendered HTML output.
   */
  html: string

  /**
   * Diagnostics produced during rendering. Includes non-fatal warnings and,
   * for backwards compatibility, the messages of any `errors`.
   */
  warnings: string[]
}

/**
 * Preset visual styles for rendered markdown content.
 */
export type MarkdownVariant = 'blog' | 'compact' | 'docs' | 'unstyled'

/**
 * Preset typography sizes for rendered markdown content.
 */
export type MarkdownSize = 'lg' | 'md' | 'sm'

/**
 * Colour scheme for rendered markdown: follow the host's dark mode, or pin it.
 */
export type MarkdownColorScheme = 'auto' | 'dark' | 'light'

/**
 * Core markdown presentation configuration.
 *
 * This type represents the configurable styling and behavior layer that can be
 * sourced from plugin defaults, globals, collection defaults, or block-level
 * overrides. It intentionally excludes runtime-only renderer props such as
 * `markdown`, `as`, and fallback nodes.
 */
export type MarkdownConfig = {
  /**
   * Additional classes applied to the rendered markdown element itself.
   */
  className?: string

  /**
   * Colour scheme for the typography and directive defaults.
   *
   * - `'auto'` (default) follows the host's Tailwind `dark:` variant, so it
   *   tracks a class- or attribute-based theme switcher when the host declares
   *   one with `@custom-variant dark`, and the OS preference otherwise.
   * - `'light'` / `'dark'` pin the palette, e.g. for a site that is always dark.
   */
  colorScheme?: MarkdownColorScheme

  /**
   * Additional classes applied to column elements within the rendered markdown, if applicable.
   *
   * @deprecated Use directive themes instead.
   */
  columnClassName?: string

  /**
   * Whether to apply horizontal gutter padding to the outer wrapper.
   *
   * Defaults to `false`.
   */
  enableGutter?: boolean

  /**
   * Whether fenced code blocks should extend beyond the normal content width
   * on larger screens.
   *
   * Defaults to `false`.
   *
   * @deprecated Use top-level or renderer-level `code.fullBleed` instead.
   */
  fullBleedCode?: boolean

  /**
   * Optional content rendered above the markdown body.
   */
  lead?: ReactNode

  /**
   * Whether heading colors should be slightly muted.
   *
   * Defaults to `false`.
   */
  mutedHeadings?: boolean

  /**
   * Options that control fenced code block rendering.
   *
   * @deprecated Use top-level or renderer-level `code` instead.
   */
  options?: RenderMarkdownOptions

  /**
   * Additional classes applied to section elements within the rendered markdown, if applicable.
   *
   * @deprecated Use directive themes instead.
   */
  sectionClassName?: string

  /**
   * Typography size preset for the rendered markdown.
   *
   * Defaults to `'lg'`.
   */
  size?: MarkdownSize

  /**
   * Visual style preset for the rendered markdown.
   *
   * Defaults to `'blog'`.
   */
  variant?: MarkdownVariant

  /**
   * Additional classes applied to the outer wrapper element.
   */
  wrapperClassName?: string
}

/** How a reference field's value renders (see `MarkdownDocsKindField`). */
export type MarkdownDocsFieldRender = 'badge' | 'boolean' | 'code' | 'markdown' | 'type'

/** One field of a reference-table kind. */
export type MarkdownDocsKindField = {
  /** Table header texts that map to this field, compared case-insensitively. */
  aliases?: string[]
  /** Shown after the name (for example `args`) when the field is not a column. */
  inline?: boolean
  /** Column header and labelled-line label (default: the key, capitalised). */
  label?: string
  /** Free text that `pmdocs facts check` never compares (summaries, notes). */
  prose?: boolean
  /**
   * `code`, `type` (chips; enums split on `|`), `badge` (beside the name),
   * `boolean` (yes/no marks; beside the name when true), or `markdown`.
   */
  render?: MarkdownDocsFieldRender
}

/**
 * A reference-table kind (`:::docs-table{kind="…"}`): data only. Fields left
 * out inherit from the kind it extends (built-in kinds extend `generic`).
 */
export type MarkdownDocsKind = {
  /** Default columns of an entries-only table (field keys; `name` comes first). */
  columns?: string[]
  /** One-sentence description for editors, agents and the spec. */
  description?: string
  /** Values that mean "no value" in a cell, besides a blank cell (for fact checks). */
  empty?: string[]
  /** Kind of each row (`data-kind`), e.g. `option`. */
  entry?: string
  /** Row kinds chosen by name: the first rule whose `prefix` the name starts with wins (`{ kind: 'option', prefix: '-' }`). */
  entryKinds?: Array<{ kind: string; prefix: string }>
  /** Kind whose definition this one starts from (default `generic`). */
  extends?: string
  /** Fields by key, merged over the inherited ones. */
  fields?: Record<string, MarkdownDocsKindField>
  /** Default `layout`. */
  layout?: 'list' | 'table' | 'tree'
  /** Default `tree` separator. */
  tree?: string
}

/** Reference documentation (`docs-table`, `entry`). */
export type MarkdownDocsConfig = {
  /** Kinds to add, or to change field by field (a built-in name changes that kind). */
  kinds?: Record<string, MarkdownDocsKind>
}

/** A short directive name: `:::flags` reads as `:::docs-table{kind="options"}`. */
export type MarkdownDirectivePreset = {
  /** Attributes the preset adds; attributes written on the directive win. */
  attributes?: Record<string, boolean | string>
  /** The directive it stands for (any built-in directive). */
  use: string
}

export type MarkdownDirectivesConfig = {
  /**
   * Short names, valid wherever the base directive is (renderer, editor,
   * linter). A name that is already a directive is ignored.
   */
  presets?: Record<string, MarkdownDirectivePreset>
}

/** What a host knows about a reference target (`resolve.ref`). */
export type MarkdownResolvedRef = {
  /** Where the reference links to. */
  href: string
  /** Shown as the link's title (an entry's summary, say). */
  title?: string
}

/** What a host knows about a linked page (`resolve.page`). */
export type MarkdownResolvedPage = {
  description?: string
  title?: string
}

/**
 * The seam to the host: lookups the renderer cannot answer from the page
 * itself. Every function is optional, may be async, and returns `undefined`
 * (or `null`) when the host does not know the target. Server-side only:
 * functions cannot be passed to client components.
 */
export type MarkdownResolveConfig = {
  /** Title and description of a link target, for `:::related`. */
  page?: (href: string) => MarkdownResolvedPage | null | Promise<MarkdownResolvedPage | null | undefined> | undefined
  /**
   * Target of a `:ref[…]` that names no entry on the page (another page of
   * the set, another set). `target` is the reference as plain text.
   */
  ref?: (target: string) => MarkdownResolvedRef | null | Promise<MarkdownResolvedRef | null | undefined> | undefined
}

export type MarkdownRenderConfig = {
  code?: MarkdownCodeConfig
  /** Short directive names (`presets`). */
  directives?: MarkdownDirectivesConfig
  /** Reference-documentation settings: `kinds` for `docs-table`. */
  docs?: MarkdownDocsConfig
  icons?: PayloadMarkdownIconsConfig
  /** Named colour palettes for `palette` / `iconPalette` and icon entries. */
  palettes?: MarkdownPalettes
  /** Host lookups for `:ref` and `:::related` (see the type). */
  resolve?: MarkdownResolveConfig
  themes?: MarkdownDirectiveThemes
} & MarkdownConfig

/**
 * Runtime-only props shared by markdown renderer components.
 */
export type BaseMarkdownRendererProps = {
  /**
   * The HTML tag used for the rendered markdown container.
   *
   * Defaults to `'article'`.
   */
  as?: keyof JSX.IntrinsicElements

  /**
   * Content rendered when the markdown input is empty or missing.
   */
  emptyFallback?: ReactNode

  /**
   * Content rendered when markdown compilation fails (`errors` is non-empty)
   * and a fallback is desired. Non-fatal warnings, such as an unknown theme
   * or attribute, do not trigger it.
   */
  errorFallback?: ReactNode

  /**
   * The markdown source string to render.
   */
  markdown?: null | string
}

/**
 * Props for the main markdown renderer component.
 *
 * This merges persisted/configurable markdown presentation settings with the
 * runtime-only rendering props required by the component itself.
 */
export type MarkdownRendererProps = {
  collectionSlug?: string
  /**
   * Highest-precedence config layer, applied after the plugin's global and
   * collection defaults and the other props. Unlike the lower layers, a set
   * class name replaces the inherited one instead of being appended; empty or
   * undefined values inherit. Markdown blocks pass their enabled `md-params`
   * here.
   */
  overrides?: MarkdownRenderConfig
  scope?: MarkdownRendererScope
  /**
   * Plugin settings to render with: the settings object, a Payload config or
   * a Payload instance (`settings={payload}`). Wins over the process-wide
   * settings registry; needed when one process builds several Payload
   * configs. `false` renders without plugin defaults.
   */
  settings?: false | null | PayloadMarkdownSettingsSource
} & BaseMarkdownRendererProps & MarkdownRenderConfig

/**
 * Options available while rendering an individual fenced code block.
 */
export interface CodeBlockOptions extends RenderMarkdownOptions {
  /**
   * The parsed language identifier for the fenced code block, if present.
   */
  lang?: string
}

/**
 * Stored Payload block data for a markdown block instance.
 */
export interface MarkdownBlockData {
  /**
   * Optional block display name assigned by Payload.
   */
  blockName?: null | string

  /**
   * The Payload block slug.
   */
  blockType: 'vlMdBlock'

  /**
   * Markdown source content for this block.
   */
  content: string

  /**
   * Optional Payload-generated block identifier.
   */
  id?: null | string

  /**
   * Per-block "Markdown Blocks Params" (`md-params`). Applied only when
   * `enable` is true; set fields override the plugin's global and collection
   * block defaults, empty fields inherit them.
   */
  'md-params'?: MarkdownBlockParams | null
}

/**
 * Stored shape of the per-block `md-params` group created by `vlMdConfig()`.
 * Values come from the database, so every property may be missing or null.
 */
export type MarkdownBlockParams = {
  config?: MarkdownBlockParamsConfig | null
  enable?: boolean | null
}

export type MarkdownBlockParamsConfig = {
  className?: null | string
  columnClassName?: null | string
  enableGutter?: boolean | null
  fullBleedCode?: boolean | null
  mutedHeadings?: boolean | null
  options?: {
    enhancedCodeBlocks?: boolean | null
    showLineNumbers?: boolean | null
    theme?: null | string
  } | null
  sectionClassName?: null | string
  size?: null | string
  variant?: null | string
  wrapperClassName?: null | string
}

/**
 * Props for the markdown block component wrapper.
 */
export interface MarkdownBlockProps extends MarkdownBlockData {
  /**
   * The slug of the collection this block is rendered within, if applicable.
   */
  collectionSlug?: string

  /** Plugin settings source passed to `MarkdownRenderer` (see its `settings` prop). */
  settings?: false | null | PayloadMarkdownSettingsSource
}
