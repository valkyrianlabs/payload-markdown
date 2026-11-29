---
title: API Reference
navTitle: API
description: Reference exports, options, renderer props, directive names, and default theme names.
order: 500
status: published
tags:
  - reference
  - api
---

# API Reference

:::toc[On this page]{depth="3" theme="compact"}
:::

## Package Exports

Main export:

```ts
import {
  DEFAULT_CALLOUT_THEMES,
  DEFAULT_CARD_THEMES,
  DEFAULT_CARDS_THEMES,
  DEFAULT_CELL_THEMES,
  DEFAULT_CODE_LANGS,
  DEFAULT_COLUMNS_THEMES,
  DEFAULT_DETAILS_THEMES,
  DEFAULT_DOCS_TABLE_THEMES,
  DEFAULT_ENTRY_THEMES,
  DEFAULT_EXCHANGE_THEMES,
  DEFAULT_SECTION_THEMES,
  DEFAULT_STEPS_THEMES,
  DEFAULT_TAB_THEMES,
  DEFAULT_TABS_THEMES,
  DEFAULT_TOC_THEMES,
  MarkdownBlock,
  markdownField,
  payloadMarkdown,
} from 'payload-markdown'
```

Server export:

```ts
import {
  MarkdownBlockComponent,
  MarkdownRenderer,
  PayloadMarkdownField,
} from 'payload-markdown/server'
```

Client export (`'use client'` components for bundled apps):

```ts
import {
  MarkdownRendererClient,
  PayloadMarkdownField,
} from 'payload-markdown/client'
```

`PayloadMarkdownField` is the same component as the server export's `PayloadMarkdownField`. Fields created by `markdownField()` use the admin component path `<package>/server#PayloadMarkdownField`, where `<package>` is the name you installed (`payload-markdown` or `@valkyrianlabs/payload-markdown`), so existing import maps for the scoped package do not change; `<package>/client#PayloadMarkdownField` resolves to the same component. `MarkdownRendererClient` adds tab, code-copy and reference-table behavior (disclosure, expand and collapse all, filter, deep links, copy-link buttons) to HTML rendered with `renderMarkdown()`: render it with `containerId` set to the id of the element that contains the HTML. Reference tables with collapsed rows need it and the stylesheet, as tabs do; see [Reference Tables](/directives/reference-tables#collapsed-rows-need-the-client-component).

MCP export (server-only, for `@payloadcms/plugin-mcp` and custom agents):

```ts
import {
  getMarkdownGuide,
  MarkdownAgentError,
  payloadMarkdownMcpPrompts,
  payloadMarkdownMcpTools,
  publishMarkdown,
  readMarkdownDocuments,
  validateMarkdown,
  withPayloadMarkdownMcp,
  writeMarkdown,
} from 'payload-markdown/mcp'
```

See [AI Agents and MCP](/agents), the [MCP tools reference](/agents/mcp-tools) and [Custom Agents](/agents/custom-agents).

The server and client exports require a bundler (they import CSS and React client code). The main, render and advanced exports load in plain Node.

Headless render export (no React, Next.js or CSS; works in plain Node):

```ts
import {
  compileMarkdown,
  createHeadingSlugger,
  extractHeadingAnchors,
  getDirectiveSpec,
  readPayloadMarkdownSettings,
  renderMarkdown,
  slugifyHeading,
} from 'payload-markdown/render'
```

Directive spec (generated from the directive registry at build time; the same data `getDirectiveSpec()` returns; `getDirectiveSpec({ docs, directives })` adds a site's kinds and presets):

```ts
import spec from 'payload-markdown/directive-spec.json' with { type: 'json' }
```

The spec lists every directive (`kind`, open and close markers, `[label]` attribute; `forms` and `leaf` for a directive that also has a one-line form, `openAttributes` when any attribute is accepted), its attributes with a `type` (`url`, `enum`, `string`, `boolean` or `number`) and an optional `format` (`icon`, `palette`, `kind`), allowed values and theme group, the built-in theme names, badge types and targets, tab-value and heading-slug rules, parser constraints, `docsTable` (reference-table kinds, row and id rules, the binding grammar and diagnostics), `inline` (the inline roles, their recognition rules, `:ref` matching and the `:fact` grammar), `codeFences` (the fence meta grammar and the terminal rules), `usage` (the synopsis grammar, option links and output), `exchange` (panes, badges and diagnostics), and `related`, `index` and `tabs.sync` (their rules and diagnostics). `specVersion` changes only when the JSON shape changes; readers must ignore keys, `format` values and optional fields they do not know (`notes` in the spec says so too).

Reference-table vectors (Markdown inputs with the tables, rows, bindings, entries and diagnostics the renderer extracts, and `inlineFacts` for documents with `:fact` roles; the native `pmdocs` tool and the skills' checker are tested against them):

```ts
import vectors from 'payload-markdown/docs-table-vectors.json' with { type: 'json' }
```

Stylesheet export:

```ts
import 'payload-markdown/styles.css'
```

Advanced export:

```ts
import {
  createHeadingSlugger,
  createPayloadMarkdownIconRegistryEntry,
  createPayloadMarkdownIconRegistrySource,
  extractHeadingAnchors,
  slugifyHeading,
  vlMdCodeBlockConfig,
  vlMdConfig,
  vlMdTailwindField,
} from 'payload-markdown/advanced'
```

## `renderMarkdown`

```ts
function renderMarkdown(markdown: string, config?: RenderMarkdownConfig): Promise<RenderedMarkdown>

type RenderMarkdownConfig = MarkdownRenderConfig & {
  collectionSlug?: string
  scope?: 'blocks' | 'field'
  // settings object, Payload config or Payload instance; false: no plugin defaults
  settings?: PayloadMarkdownSettingsSource | false | null
}

type RenderedMarkdown = {
  diagnostics: RenderDiagnostic[]
  entries: DocEntry[]
  errors: string[]
  headings: Array<{ depth: number; id: string; text: string }>
  html: string
  links: Array<{ kind: 'definition' | 'directive' | 'image' | 'link'; url: string }>
  text: string
  warnings: string[]
}

type RenderDiagnostic = {
  code?: string
  column?: number
  line?: number
  message: string
  severity: 'error' | 'info' | 'warning'
  // config: a problem with the render configuration (e.g. a directive preset), repeated on every render
  source: 'code' | 'config' | 'directive' | 'icon' | 'render' | 'theme'
}
```

Like `MarkdownRenderer`, `renderMarkdown` applies the plugin defaults for `scope` (default `field`) and `collectionSlug` from `settings`, or from the process-wide settings registry when `settings` is omitted. `readPayloadMarkdownSettings(source)` returns the settings stored on a Payload config or instance.

`links` lists authored URLs before sanitization; unsafe directive links are removed from `html` and reported in `diagnostics`.

## Reference Entries

`entries` lists the rows of every `docs-table` and every standalone `:::entry`: tables in the order they start in the source, each table's rows in tree order. `id` is the exact row id in `html`, so it is safe to link to.

```ts
type DocEntry = {
  id: string
  name: string
  path: string[]
  depth: number
  kind: string
  key: string // the binding key: path with <…> positionals removed
  fields: Record<string, string> // as authored; absent fields are left out
  values: Record<string, string> // comparable values of the fields
  summary?: string
  fact?: string // explicit binding, resolved against the table's from
  parent?: string // the parent row's id
  line?: number
  synthetic?: true // a tree parent the table did not write
  table?: { caption?: string; from?: string; id?: string; kind: string }
}
```

A `:since[…]` or `:deprecated[…]` inside an entry (its cells, detail or body) sets `fields` and `values` for `since` / `deprecated` when the entry does not state them; see [Inline Roles](/directives/inline-roles#since-and-deprecated).

Diagnostics of reference tables have stable codes (listed in [Reference Tables](/directives/reference-tables#diagnostics)); `entry-unmatched` and `entry-attribute-typo` are `info`, which never fail a strict check.

## `PayloadMarkdownConfig`

```ts
type PayloadMarkdownConfig = {
  code?: MarkdownCodeConfig
  collections?: Partial<Record<CollectionSlug, PayloadMarkdownCollectionConfig | true>>
  config?: ConfigOptions
  enabled?: boolean
  icons?: PayloadMarkdownIconsConfig
  themes?: MarkdownDirectiveThemes
}
```

`enabled` defaults to enabled behavior. Set `enabled: false` only when you want the plugin to return the incoming Payload config unchanged.

## `PayloadMarkdownIconsConfig`

```ts
type PayloadMarkdownIconPack = {
  alias: string
  path: string
}

type PayloadMarkdownIconsConfig = {
  baseDir: string
  packs: PayloadMarkdownIconPack[]
}
```

Icon refs in Markdown use `@pack/name`, such as `@fa-duotone/home`. The plugin validates pack aliases, pack paths, icon refs, traversal attempts, unknown packs, and missing SVG files.

## `PayloadMarkdownCollectionConfig`

```ts
type PayloadMarkdownCollectionConfig = {
  code?: MarkdownCodeConfig
  config?: ConfigOptions
  field?: Omit<MarkdownFieldOptions, 'name'>
  fieldName?: string
  installField?: boolean
  installIntoBlocks?: boolean
  themes?: MarkdownDirectiveThemes
}
```

## `MarkdownCodeConfig`

```ts
type MarkdownCodeConfig = {
  enhanced?: boolean
  fullBleed?: boolean
  langs?: string[]
  lineNumbers?: boolean
  shikiTheme?: string
}
```

Defaults:

- `enhanced`: `true`
- `lineNumbers`: `true` when enhanced rendering is enabled
- `shikiTheme`: `github-dark`
- `fullBleed`: `false`

## `MarkdownConfig`

```ts
type MarkdownConfig = {
  className?: string
  enableGutter?: boolean
  lead?: ReactNode
  mutedHeadings?: boolean
  size?: 'lg' | 'md' | 'sm'
  variant?: 'blog' | 'compact' | 'docs' | 'unstyled'
  wrapperClassName?: string

  // Deprecated aliases
  columnClassName?: string
  fullBleedCode?: boolean
  options?: RenderMarkdownOptions
  sectionClassName?: string
}
```

## `MarkdownRenderConfig`

```ts
type MarkdownRenderConfig = {
  code?: MarkdownCodeConfig
  directives?: { presets?: Record<string, MarkdownDirectivePreset> }
  docs?: MarkdownDocsConfig
  icons?: PayloadMarkdownIconsConfig
  resolve?: MarkdownResolveConfig // host lookups, server only (below)
  themes?: MarkdownDirectiveThemes
} & MarkdownConfig

// Host lookups for what the page cannot answer itself. Each may be async and
// returns undefined or null when the host does not know the target.
type MarkdownResolveConfig = {
  page?: (href: string) => MarkdownResolvedPage | null | undefined | Promise<MarkdownResolvedPage | null | undefined>
  ref?: (target: string) => MarkdownResolvedRef | null | undefined | Promise<MarkdownResolvedRef | null | undefined>
}

type MarkdownResolvedRef = { href: string; title?: string }
type MarkdownResolvedPage = { description?: string; title?: string }

// A short directive name: `:::flags` reads as `:::docs-table{kind="options"}`.
type MarkdownDirectivePreset = { attributes?: Record<string, boolean | string>; use: string }

// Reference-table kinds to add, or to change field by field.
type MarkdownDocsConfig = { kinds?: Record<string, MarkdownDocsKind> }

type MarkdownDocsKind = {
  columns?: string[] // default columns of an entries-only table
  description?: string
  empty?: string[] // values that mean "no value" for fact checks
  entry?: string // row kind (data-kind)
  entryKinds?: Array<{ kind: string; prefix: string }> // row kinds chosen by name prefix
  extends?: string // default 'generic'
  fields?: Record<string, MarkdownDocsKindField>
  layout?: 'list' | 'table' | 'tree'
  tree?: string // default tree separator
}

type MarkdownDocsKindField = {
  aliases?: string[] // header texts that map to the field, case-insensitive
  inline?: boolean // shown after the name when not a column
  label?: string
  prose?: boolean // never compared by pmdocs facts check
  render?: 'badge' | 'boolean' | 'code' | 'markdown' | 'type'
}
```

`docs` and `directives` layer like `themes`: plugin, collection, then render config.

### `resolve`

```ts
type MarkdownResolveConfig = {
  page?: (href: string) => MarkdownResolvedPage | null | undefined | Promise<MarkdownResolvedPage | null | undefined>
  ref?: (target: string) => MarkdownResolvedRef | null | undefined | Promise<MarkdownResolvedRef | null | undefined>
}

type MarkdownResolvedPage = { description?: string; title?: string }
type MarkdownResolvedRef = { href: string; title?: string }
```

`resolve` holds lookups the renderer cannot answer from the page itself; every function is optional, may be async, and returns `null` or `undefined` when the host does not know the target. `page` is called by [`:::related`](/directives/related) with a card's URL as authored (the same value as in `links`), once per URL and render, only for cards that need it: its `title` replaces a link text that is empty or the URL itself, and its `description` is shown when the item has none. Without `page`, or when it returns nothing, a card shows what was authored. A lookup that throws is reported as `related-resolve-failed` (a warning) and leaves the card as authored.

Pass `resolve` to `renderMarkdown()` or as a `MarkdownRenderer` prop. The functions stay on the server: `MarkdownRenderer` is a server component and hands its client component only an element id, so do not pass `resolve` from a client component. Plugin options do not take `resolve`; each layer of render config that sets a function replaces that function only.

`resolve.ref(target)` is asked for a `:ref` that names no entry or heading on the page (`target` is the reference as plain text, `--mode` or `remote add`); return `{ href, title }` to link it, for example to another page of the docs set. Results are used only when `href` is a relative URL or uses an allowed protocol; within one render each target is asked once. Without a result the reference is `unresolved-ref` and renders as text; a resolver that throws or rejects is `ref-resolve-failed` (warning) and the render continues. `resolve` holds functions, so pass it to `renderMarkdown` or `MarkdownRenderer` on the server; it is never sent to a client component. In the editor linter, `lintMarkdownDirectives(markdown, { externalRefs: true })` leaves such references unreported.

## `ConfigOptions`

`config` can be shared or split by field and block scope:

```ts
type ConfigOptions =
  | MarkdownConfig
  | {
      blocks?: MarkdownConfig
      field?: MarkdownConfig
    }
```

## Renderer Props

```ts
type MarkdownRendererProps = {
  as?: keyof JSX.IntrinsicElements
  collectionSlug?: string
  emptyFallback?: ReactNode
  errorFallback?: ReactNode
  markdown?: null | string
  scope?: 'blocks' | 'field'
  settings?: PayloadMarkdownSettingsSource | false | null
} & MarkdownRenderConfig
```

## Markdown Field Options

```ts
type MarkdownFieldOptions = {
  admin?: Partial<TextField['admin']>
  defaultValue?: string
  label?: string
  localized?: boolean
  name?: string
  required?: boolean
}
```

## Directive Names

Layout directives:

- `section`
- `2col`
- `3col`
- `cell`

Static directives:

- `badge`
- `badges`
- `button`
- `buttons`
- `callout`
- `details`
- `toc`
- `steps`
- `cards`
- `card`
- `tabs`
- `tab`
- `related`

Reference directives:

- `docs-table` (also `::docs-table` directly above a pipe table)
- `entry`
- `index`
- `usage` (`::usage[synopsis]`, also a ```` ```usage ```` fence)
- `exchange`

Inline roles (`:name[label]{attributes}`, see [Inline Roles](/directives/inline-roles)):

- `kbd`
- `since`
- `deprecated`
- `ref` (`to`)
- `fact` (`id`, `field`)

Close markers:

- `:::`
- `:::end`
- `:::endcol`
- `:::endsection`

## Directive Theme Groups

```ts
type MarkdownDirectiveThemes = {
  callout?: MarkdownDirectiveThemeGroup
  card?: MarkdownDirectiveThemeGroup
  cards?: MarkdownDirectiveThemeGroup
  cell?: MarkdownDirectiveThemeGroup
  columns?: MarkdownDirectiveThemeGroup
  details?: MarkdownDirectiveThemeGroup
  docsTable?: MarkdownDirectiveThemeGroup
  entry?: MarkdownDirectiveThemeGroup
  exchange?: MarkdownDirectiveThemeGroup
  index?: MarkdownDirectiveThemeGroup
  related?: MarkdownDirectiveThemeGroup
  section?: MarkdownDirectiveThemeGroup
  steps?: MarkdownDirectiveThemeGroup
  tab?: MarkdownDirectiveThemeGroup
  tabs?: MarkdownDirectiveThemeGroup
  toc?: MarkdownDirectiveThemeGroup
}
```

Theme items use `classes`:

```ts
type MarkdownDirectiveTheme = {
  classes: string
  label?: string
  name: string
}
```

## Default Theme Names

Callout:

- `soft`
- `solid`
- `glass`

Card:

- `default`
- `muted`
- `glass`
- `cyan`
- `violet`
- `emerald`
- `amber`
- `danger`

Cards:

- `default`
- `compact`
- `spacious`
- `feature-grid`

Steps:

- `default`
- `muted`
- `glass`
- `cyan`

Tabs:

- `default`
- `muted`
- `glass`
- `underline`
- `pills`

Tab:

- `default`
- `muted`
- `glass`

Details:

- `default`
- `muted`
- `glass`

Docs table:

- `default`
- `panel`
- `muted`
- `glass`
- `plain`

Entry:

- `default`
- `muted`
- `glass`
- `plain`

Related:

- `default`
- `muted`
- `plain`

Index:

- `default`
- `panel`
- `muted`

TOC:

- `default`
- `compact`
- `sidebar`

Section:

- `default`
- `muted`
- `panel`

Columns:

- `default`
- `panel`

Cell:

- `default`
- `panel`
