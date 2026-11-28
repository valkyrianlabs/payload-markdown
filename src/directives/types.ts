import type { Element, ElementContent } from 'hast'
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive'
import type { Data } from 'unist'

import type { MarkdownDirectiveThemes, MarkdownRenderConfig } from '../types/core.js'
import type { directiveDefinitions } from './registry.js'
import type { DirectiveThemeGroupName, ResolvedDirectiveTheme } from './themes.js'

/*
 * Directive names, kinds and tag names are derived from the registry's
 * definitions (src/directives/registry.ts): adding a definition there is what
 * makes a name valid.
 */
type RegisteredDefinition = (typeof directiveDefinitions)[number]

export type MarkdownDirectiveName = RegisteredDefinition['name']
export type LayoutDirectiveKind = RegisteredDefinition['kind']
export type GridDirectiveName = Extract<RegisteredDefinition, { kind: 'grid' }>['name']
/** Structural layout directives (sections, grids and their cells). */
export type LayoutDirectiveName = Extract<RegisteredDefinition, { kind: 'cell' | 'grid' | 'section' }>['name']
export type StaticDirectiveName = Exclude<MarkdownDirectiveName, LayoutDirectiveName>
export type LayoutName = MarkdownDirectiveName

/** Layout token data: `vlPlace` is the marker's 1-based source position. */
export type LayoutTokenData = { vlPlace?: { column: number; line: number } } & Data

export type LayoutToken =
  | {
      action: 'close'
      data?: LayoutTokenData
      type: 'vlLayoutToken'
    }
  | {
      action: 'closeGrid'
      data?: LayoutTokenData
      type: 'vlLayoutToken'
    }
  | {
      action: 'closeSection'
      data?: LayoutTokenData
      type: 'vlLayoutToken'
    }
  | {
      action: 'open'
      attributes?: Record<string, boolean | string>
      data?: LayoutTokenData
      label?: string
      name: LayoutName
      type: 'vlLayoutToken'
    }

export type DirectiveChild = ContainerDirective['children'][number]
export type MarkdownDirectiveNode = ContainerDirective | LeafDirective

export type LayoutDirectiveTransformContext = {
  isSupportedDirectiveName: (name: string) => boolean
}

export type LayoutDirectiveClassHelpers = {
  groupChildrenIntoCells: (
    children: ElementContent[],
    columnClassName?: string,
    cellTheme?: ResolvedDirectiveTheme,
  ) => ElementContent[]
  mergeClassNames: (...values: Array<string | undefined>) => string[]
  /**
   * Reserves a group of element ids that must stay unique within one render
   * (CORE-20). Returns the bases unchanged when all are free; otherwise every
   * base gets the same smallest free `-n` suffix. Ids already present in the
   * tree (headings, footnotes) are pre-reserved.
   */
  reserveIds: (bases: string[]) => string[]
}

export type LayoutDirectiveEditorMetadata = {
  detail?: string
  label: string
  snippet: string
  snippets?: Array<{
    detail?: string
    label: string
    snippet: string
  }>
}

export type DirectiveValidationContext = {
  attributes: Record<string, boolean | string>
  name: string
}

/**
 * Attribute types the directive spec cannot infer. An attribute listed in
 * `attributeValues` is an enum (a boolean when its values are exactly `true`
 * and `false`), one listed in `themeAttributes` names a theme; everything
 * else is a plain string unless declared here.
 */
export type DirectiveAttributeTypeDeclaration =
  | { max?: number; min?: number; type: 'number' }
  | { type: 'boolean' }
  /** An enum the definition validates in code (its values are not offered as editor completions). */
  | { type: 'enum'; values: readonly string[] }
  /** One `@pack/name` icon ref, or a comma-separated list of entries that may add `palette=<name>`. */
  | { type: 'icon' }
  /** A palette name (built-in, configured, or managed in the admin). */
  | { type: 'palette' }
  /** A link target, protocol-checked like Markdown links. */
  | { type: 'url' }

/**
 * Element properties (hast names, per tag name) that the directive's mdast
 * stage emits and rehype-sanitize must keep. The registry adds the
 * directive's own `tagName` with `dataVlLayout` for directives that carry the
 * layout marker, and the sanitize schema is the base allowlist plus these.
 * Elements built in `applyHast` run after sanitizing and need no entry.
 */
export type DirectiveSanitizeAllowlist = Readonly<Partial<Record<string, readonly string[]>>>

/** Receives the diagnostics of a leaf builder. */
export type DirectiveMessageSink = {
  message: (reason: string) => unknown
}

/** Options of the editor linter (`lintMarkdownDirectives`). */
export type LintMarkdownDirectivesOptions = {
  /**
   * Configured icon pack aliases. When provided, icon refs to other packs are
   * reported exactly like the renderer does ("Unknown icon pack").
   */
  iconPacks?: readonly string[]
  /**
   * Known palette names. When provided, unknown `palette` / `iconPalette`
   * values and icon-entry palettes are reported like the renderer does.
   */
  palettes?: readonly string[]
  /** Configured directive themes (names are what matters). */
  themes?: MarkdownDirectiveThemes
}

/** Close markers the directive grammar knows; see `layoutDirectiveRegistry.closeMarkers`. */
export type DirectiveCloseMarker = ':::' | ':::end' | ':::endcol' | ':::endsection'

/** The `:::name[label]{attributes}` … `:::` form. */
export type DirectiveContainerForm = {
  /** Editor close-label text shown after a generic `:::` closer (default `end<name>`). */
  closeLabel?: string
  /** Markers that close the directive (default `[':::']`). */
  closeMarkers?: readonly DirectiveCloseMarker[]
  /** Attribute that the `[label]` stands for; both given and different is reported. */
  labelAttribute?: string
}

/** The `::name[label]{attributes}` form: one line (attributes may span lines). */
export type DirectiveLeafForm = {
  /**
   * Builds the leaf directive node for a directive line the scanner found,
   * reporting problems to `sink`. `undefined` leaves the line as text.
   */
  build: (line: string, sink: DirectiveMessageSink, config: MarkdownRenderConfig) => LeafDirective | undefined
  /** Editor diagnostics for the same line; must cover what `build` reports. */
  lint: (line: string, options: LintMarkdownDirectivesOptions) => string[]
  /**
   * Give the built element the layout marker (`data-vl-layout`), so the
   * definition's `applyHast` runs on it after sanitizing. Leave it off when
   * `build` emits the final element.
   */
  marker?: boolean
}

/** A container directive the editor linter is tracking. */
export type DirectiveLintFrame = {
  from: number
  /** Something other than a directive marker was seen inside the frame. */
  hasContent?: boolean
  line: number
  name: string
  /** Heading depth a grid was opened under (grids only). */
  parentHeadingDepth?: number
  /** Directive-specific state owned by the definition's lint hooks. */
  state?: unknown
}

export type DirectiveLintOpenContext = {
  attributes: Record<string, boolean | string>
  /** The frame being opened; hooks may set `frame.state`. */
  frame: DirectiveLintFrame
  label?: string
  /** Frames open before this one, innermost last. */
  stack: readonly DirectiveLintFrame[]
}

/**
 * Nesting checks for the editor linter, which reads the document as a stream
 * of markers. They mirror what `validateMdast` reports on the compiled tree.
 */
export type DirectiveLintHooks = {
  /** Diagnostics when the frame closes (explicitly, by a parent closing, or at the end). */
  close?: (frame: DirectiveLintFrame) => string[]
  /** Diagnostics when the directive opens. */
  open?: (context: DirectiveLintOpenContext) => string[]
}

export type LayoutDirectiveDefinition<Name extends string = string, Kind extends string = string> = {
  /** Attribute names, in suggestion order ("Did you mean …?" prefers earlier names). */
  allowedAttributes?: readonly string[]
  applyHast?: (
    node: Element,
    config: MarkdownRenderConfig,
    helpers: LayoutDirectiveClassHelpers,
  ) => void
  /** Types not implied by `attributeValues` or `themeAttributes` (see the type). */
  attributeTypes?: Partial<Record<string, DirectiveAttributeTypeDeclaration>>
  /** Values the editor offers; also makes the attribute an enum (or boolean) in the spec. */
  attributeValues?: Partial<Record<string, readonly string[]>>
  /** The container form; a directive has a container form, a leaf form, or both. */
  container?: DirectiveContainerForm
  defaultAttributes?: Record<string, string>
  description?: string
  editor: LayoutDirectiveEditorMetadata
  getMdastRenderProperties?: (node: ContainerDirective) => Record<string, unknown>
  /** `grid`, `section` and `cell` drive layout compilation; other kinds are the name. */
  kind: Kind
  /** The leaf form. */
  leaf?: DirectiveLeafForm
  /** Editor-linter nesting checks (container form). */
  lint?: DirectiveLintHooks
  name: Name
  public?: boolean
  sanitize?: DirectiveSanitizeAllowlist
  supportsAttributes?: boolean
  /** Element the directive renders as (the layout marker and `applyHast` target). */
  tagName: string
  themeAttributes?: Partial<Record<string, DirectiveThemeGroupName>>
  transformMdast?: (
    node: ContainerDirective,
    context: LayoutDirectiveTransformContext,
  ) => void
  /**
   * Extra sentence for an "Unknown theme" diagnostic, for a value that is
   * likely a mix-up (a callout variant given as its theme, say).
   */
  unknownThemeHint?: (attribute: string, value: string) => string | undefined
  validateAttributes?: (context: DirectiveValidationContext) => string[]
  validateMdast?: (node: ContainerDirective) => string[]
}

/**
 * Declares a directive definition. Only a typing helper: it keeps the
 * literal `name` and `kind`, so the registry can derive its unions.
 */
export function defineDirective<const Name extends string, const Kind extends string>(
  definition: LayoutDirectiveDefinition<Name, Kind>,
): LayoutDirectiveDefinition<Name, Kind> {
  return definition
}
