import type { Completion, CompletionContext } from '@codemirror/autocomplete'

import { autocompletion, snippetCompletion } from '@codemirror/autocomplete'

import type { MarkdownEditorDirectiveConfig } from '../directiveConfig.js'

import { getDocsKindDefinitions, getDocsKindNames } from '../../directives/docs/kinds.js'
import { INLINE_ROLE_DEFINITIONS } from '../../directives/inline/roles.js'
import { resolveDirectivePresets } from '../../directives/presets.js'
import { layoutDirectiveRegistry } from '../../directives/registry.js'
import { getDirectiveThemeNames } from '../../directives/themes.js'
import { getEditorPaletteNames } from '../directiveConfig.js'

/** `:::name` for directives with a container form, `::name` for leaf-only ones (completion details). */
function getMarkerPrefix(name: string): string {
  return layoutDirectiveRegistry.get(name)?.container || !layoutDirectiveRegistry.isLeafDirectiveName(name)
    ? `:::${name}`
    : `::${name}`
}

function getPresets(config: MarkdownEditorDirectiveConfig) {
  return resolveDirectivePresets(config.directives, layoutDirectiveRegistry.isSupportedDirectiveName)
}

/** A preset name stands for its base directive. */
function resolveName(name: string, config: MarkdownEditorDirectiveConfig): string {
  return getPresets(config).get(name)?.use ?? name
}

function escapePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** `::name` lines of leaf directives (button, badge, docs-table) and leaf-capable presets. */
function getLeafPatterns(config: MarkdownEditorDirectiveConfig) {
  const names = [
    ...layoutDirectiveRegistry.leafDirectiveNames,
    ...[...getPresets(config)].filter(([, preset]) => layoutDirectiveRegistry.isLeafDirectiveName(preset.use)).map(([name]) => name),
  ]
  const alternatives = names.map(escapePattern).join('|')

  return {
    beforeCursor: new RegExp(`^\\s*::(${alternatives})(?:\\[[^\\]]*\\])?\\s*\\{([^}]*)$`),
    open: new RegExp(`^\\s*::(${alternatives})(?:\\[[^\\]]*\\])?\\s*\\{`),
  }
}

const DEFAULT_LEAF_PATTERNS = getLeafPatterns({})

/** Snippets for configured presets: `:::flags[…]` (and `::flags[…]` when the base has a leaf form). */
function getPresetCompletionOptions(config: MarkdownEditorDirectiveConfig) {
  return [...getPresets(config)].flatMap(([name, preset]) => {
    const definition = layoutDirectiveRegistry.get(preset.use)
    if (!definition) return []

    const detail = `Preset for ${preset.use}${preset.attributes ? ` {${preset.attributes}}` : ''}`
    const forms = [
      ...(definition.container ? [`:::${name}[\${Label}]\n\${Content}\n:::\n\${}`] : []),
      ...(definition.leaf ? [`::${name}[\${Label}]\${}`] : []),
    ]

    return forms.map((snippet) =>
      snippetCompletion(snippet, {
        type: 'keyword',
        detail,
        info: definition.description,
        label: snippet.startsWith(':::') ? `:::${name}` : `::${name}`,
      }),
    )
  })
}

export function getDirectiveCompletionOptions(config: MarkdownEditorDirectiveConfig = {}) {
  return [...getBuiltInDirectiveCompletionOptions(), ...getPresetCompletionOptions(config)]
}

function getBuiltInDirectiveCompletionOptions() {
  return layoutDirectiveRegistry.getPublicDefinitions().flatMap((definition) => {
    const label = definition.editor.label.startsWith(':')
      ? definition.editor.label
      : `:::${definition.name}`
    const snippets = [
      {
        detail: definition.editor.detail,
        label,
        snippet: definition.editor.snippet,
      },
      ...(definition.editor.snippets ?? []).map((snippet) => ({
        detail: snippet.detail ?? definition.editor.detail,
        label: snippet.label,
        snippet: snippet.snippet,
      })),
    ]

    return snippets.map((snippet) =>
      snippetCompletion(snippet.snippet, {
        type: 'keyword',
        detail: snippet.detail,
        info: definition.description,
        label: snippet.label,
      }),
    )
  })
}

export function getDirectiveAttributeCompletionOptions(
  name: string,
  config: MarkdownEditorDirectiveConfig = {},
): Completion[] {
  const definition = layoutDirectiveRegistry.get(resolveName(name, config))
  const attributes = definition?.allowedAttributes ?? []
  const detailPrefix = getMarkerPrefix(name)

  return attributes.map((attribute) =>
    snippetCompletion(`${attribute}="\${${attribute}}"`, {
      type: 'property',
      detail: `${detailPrefix} attribute`,
      label: attribute,
    }),
  )
}

export function getDirectiveThemeValueCompletionOptions(
  name: string,
  attribute: string,
  config: MarkdownEditorDirectiveConfig = {},
): Completion[] {
  const definition = layoutDirectiveRegistry.get(resolveName(name, config))
  const groupName = definition?.themeAttributes?.[attribute]
  const detailPrefix = getMarkerPrefix(name)

  if (definition?.attributeTypes?.[attribute]?.type === 'docsKind')
    return getKindCompletionOptions(definition.name === 'entry', config)

  if (attribute === 'palette' || attribute === 'iconPalette') return getPaletteCompletionOptions(config)

  if (attribute === 'icon')
    return (config.iconPacks ?? []).map((alias) => ({
      type: 'constant',
      detail: 'icon pack',
      label: `@${alias}/`,
    }))

  if (!groupName)
    return (definition?.attributeValues?.[attribute] ?? []).map((value) => ({
      type: 'constant',
      detail: `${detailPrefix} ${attribute}`,
      label: value,
    }))

  return getDirectiveThemeNames(groupName, config.themes).map((themeName) => ({
    type: 'constant',
    detail: `${groupName} theme`,
    label: themeName,
  }))
}

/** Kind names for `docs-table`; for `entry`, also the kinds' row kinds (`option`, `field`, …). */
function getKindCompletionOptions(entry: boolean, config: MarkdownEditorDirectiveConfig): Completion[] {
  const kinds = getDocsKindNames(config.docs)
  const rowKinds = entry
    ? Object.values(getDocsKindDefinitions(config.docs)).flatMap((kind) => (kind.entry ? [kind.entry] : []))
    : []

  return [...new Set([...kinds, ...rowKinds])].map((name) => ({
    type: 'constant',
    detail: rowKinds.includes(name) && !kinds.includes(name) ? 'entry kind' : 'docs-table kind',
    label: name,
  }))
}

/** Palette names: configured ones plus, once loaded, those managed in the admin. */
export function getPaletteCompletionOptions(config: MarkdownEditorDirectiveConfig = {}): Completion[] {
  const names = getEditorPaletteNames(config) ?? config.palettes ?? []

  return names.map((name) => ({ type: 'constant', detail: 'palette', label: name }))
}

function attributeCompletionSource(
  context: CompletionContext,
  config: MarkdownEditorDirectiveConfig,
) {
  const line = context.state.doc.lineAt(context.pos)
  const beforeCursor = line.text.slice(0, context.pos - line.from)
  const leafPatterns = config.directives ? getLeafPatterns(config) : DEFAULT_LEAF_PATTERNS
  const containerMatch = beforeCursor.match(/^\s*:::([\w-]+)(?:\[[^\]]*\])?\s*\{([^}]*)$/)
  const leafMatch = beforeCursor.match(leafPatterns.beforeCursor)
  const multilineMatch =
    containerMatch || leafMatch
      ? null
      : findOpenDirectiveAttributeBlock(context, beforeCursor, leafPatterns.open)
  const directiveMatch = containerMatch
    ? {
        name: containerMatch[1],
        attributesBeforeCursor: containerMatch[2],
      }
    : leafMatch
      ? {
          name: leafMatch[1],
          attributesBeforeCursor: leafMatch[2],
        }
      : multilineMatch

  if (!directiveMatch) return null

  const { name, attributesBeforeCursor } = directiveMatch

  // `palette=` inside an icon entry: icon="@pack/a palette=|"
  const iconPaletteMatch = attributesBeforeCursor.match(/(?:^|\s)icon=["'][^"']*\spalette=([\w-]*)$/)

  if (iconPaletteMatch) {
    const options = getPaletteCompletionOptions(config)

    return options.length > 0 ? { from: context.pos - iconPaletteMatch[1].length, options } : null
  }

  const valueMatch = attributesBeforeCursor.match(
    /(?:^|\s)(align|complete|dense|gap|theme|cardTheme|cellTheme|icon|iconPalette|iconPosition|interval|kind|layout|linkScope|newTab|open|palette|required|size|stack|stepTheme|striped|style|tabTheme|target|type|variant|wrap)=["']?([^"'\s}]*)$/,
  )

  if (valueMatch) {
    const [, attribute, typedValue] = valueMatch
    const options = getDirectiveThemeValueCompletionOptions(name, attribute, config)

    if (options.length === 0) return null

    return {
      from: context.pos - typedValue.length,
      options,
    }
  }

  const attributeMatch = attributesBeforeCursor.match(/(?:^|\s)([\w-]*)$/)
  const typedAttribute = attributeMatch?.[1] ?? ''
  const options = getDirectiveAttributeCompletionOptions(name, config)

  if (options.length === 0) return null
  if (!context.explicit && typedAttribute.length === 0) return null

  return {
    from: context.pos - typedAttribute.length,
    options,
  }
}

function findOpenDirectiveAttributeBlock(
  context: CompletionContext,
  attributesBeforeCursor: string,
  leafOpen: RegExp,
): { attributesBeforeCursor: string; name: string } | null {
  const line = context.state.doc.lineAt(context.pos)

  for (let lineNumber = line.number - 1; lineNumber >= 1; --lineNumber) {
    const previousLine = context.state.doc.line(lineNumber).text
    const trimmed = previousLine.trim()

    if (!trimmed) break
    if (trimmed.includes('}')) break

    const containerMatch = previousLine.match(/^\s*:::([\w-]+)(?:\[[^\]]*\])?\s*\{/)
    if (containerMatch)
      return {
        name: containerMatch[1],
        attributesBeforeCursor,
      }

    const leafMatch = previousLine.match(leafOpen)
    if (leafMatch)
      return {
        name: leafMatch[1],
        attributesBeforeCursor,
      }
  }

  return null
}

/** Snippets for the inline roles (`:kbd[…]`, `:ref[…]`, …). */
export function getInlineRoleCompletionOptions(): Completion[] {
  return INLINE_ROLE_DEFINITIONS.map((role) =>
    snippetCompletion(role.editor.snippet, {
      type: 'keyword',
      detail: role.editor.detail,
      info: role.description,
      label: `:${role.name}`,
    }),
  )
}

/**
 * `:name` inside prose: after a boundary (not a word character or another
 * `:`, as the inline scanner requires), with at least one letter typed so a
 * colon in a sentence does not open the list.
 */
function inlineRoleCompletionSource(context: CompletionContext) {
  const match = context.matchBefore(/(?:^|[^\w:]):[a-z]*$/)
  if (!match) return null

  const colon = match.text.startsWith(':') ? match.from : match.from + 1
  const typed = context.state.sliceDoc(colon, context.pos)

  if (typed.length < 2 && !context.explicit) return null

  // `::` / `:::` at the start of a line are block directives.
  const line = context.state.doc.lineAt(context.pos)
  if (!line.text.slice(0, colon - line.from).trim() && typed.length < 2) return null

  return { from: colon, options: getInlineRoleCompletionOptions() }
}

function directiveCompletionSource(
  context: CompletionContext,
  config: MarkdownEditorDirectiveConfig = {},
) {
  const attributeResult = attributeCompletionSource(context, config)
  if (attributeResult) return attributeResult

  const leafMatch = context.matchBefore(/::[\w-]*/)
  if (leafMatch) {
    const line = context.state.doc.lineAt(context.pos)
    const beforeLeaf = line.text.slice(0, leafMatch.from - line.from)
    const typedLeaf = line.text.slice(leafMatch.from - line.from, leafMatch.to - line.from)

    if (!typedLeaf.startsWith(':::') && !beforeLeaf.trim())
      return {
        from: leafMatch.from,
        options: getDirectiveCompletionOptions(config).filter((option) =>
          typeof option.label === 'string'
            ? option.label.startsWith('::') && !option.label.startsWith(':::')
            : false,
        ),
      }
  }

  const match = context.matchBefore(/:::[\w-]*/)

  if (!match) return inlineRoleCompletionSource(context)
  if (match.from === match.to && !context.explicit) return null

  return {
    from: match.from,
    options: getDirectiveCompletionOptions(config).filter((option) =>
      typeof option.label === 'string' ? option.label.startsWith(':::') : true,
    ),
  }
}

/**
 * Directive completions that know the field's configured themes, icon packs
 * and palettes (CORE-8). `config` comes from `field.admin.custom.payloadMarkdown`.
 */
export function createDirectiveCompletions(config: MarkdownEditorDirectiveConfig = {}) {
  return autocompletion({
    activateOnTyping: true,
    override: [(context: CompletionContext) => directiveCompletionSource(context, config)],
  })
}

export const directiveCompletions = createDirectiveCompletions()
