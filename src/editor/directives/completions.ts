import type { Completion, CompletionContext } from '@codemirror/autocomplete'

import { autocompletion, snippetCompletion } from '@codemirror/autocomplete'

import type { MarkdownEditorDirectiveConfig } from '../directiveConfig.js'

import { layoutDirectiveRegistry } from '../../directives/registry.js'
import { getDirectiveThemeNames } from '../../directives/themes.js'
import { getEditorPaletteNames } from '../directiveConfig.js'

/** `::name` for leaf directives, `:::name` otherwise (completion details). */
function getMarkerPrefix(name: string): string {
  return layoutDirectiveRegistry.isLeafDirectiveName(name) ? `::${name}` : `:::${name}`
}

// `::name` lines of the registry's leaf directives (button, badge).
const LEAF_NAMES_PATTERN = layoutDirectiveRegistry.leafDirectiveNames.join('|')
const LEAF_ATTRIBUTES_BEFORE_CURSOR = new RegExp(
  `^\\s*::(${LEAF_NAMES_PATTERN})(?:\\[[^\\]]*\\])?\\s*\\{([^}]*)$`,
)
const LEAF_ATTRIBUTES_OPEN = new RegExp(`^\\s*::(${LEAF_NAMES_PATTERN})(?:\\[[^\\]]*\\])?\\s*\\{`)

export function getDirectiveCompletionOptions() {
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

export function getDirectiveAttributeCompletionOptions(name: string): Completion[] {
  const definition = layoutDirectiveRegistry.get(name)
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
  const definition = layoutDirectiveRegistry.get(name)
  const groupName = definition?.themeAttributes?.[attribute]
  const detailPrefix = getMarkerPrefix(name)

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
  const containerMatch = beforeCursor.match(/^\s*:::(\w+)(?:\[[^\]]*\])?\s*\{([^}]*)$/)
  const leafMatch = beforeCursor.match(LEAF_ATTRIBUTES_BEFORE_CURSOR)
  const multilineMatch =
    containerMatch || leafMatch
      ? null
      : findOpenDirectiveAttributeBlock(context, beforeCursor)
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
    /(?:^|\s)(align|gap|theme|cardTheme|cellTheme|icon|iconPalette|iconPosition|interval|linkScope|newTab|palette|size|stack|stepTheme|style|tabTheme|target|type|variant|wrap)=["']?([^"'\s}]*)$/,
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
  const options = getDirectiveAttributeCompletionOptions(name)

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
): { attributesBeforeCursor: string; name: string } | null {
  const line = context.state.doc.lineAt(context.pos)

  for (let lineNumber = line.number - 1; lineNumber >= 1; --lineNumber) {
    const previousLine = context.state.doc.line(lineNumber).text
    const trimmed = previousLine.trim()

    if (!trimmed) break
    if (trimmed.includes('}')) break

    const containerMatch = previousLine.match(/^\s*:::(\w+)(?:\[[^\]]*\])?\s*\{/)
    if (containerMatch)
      return {
        name: containerMatch[1],
        attributesBeforeCursor,
      }

    const leafMatch = previousLine.match(LEAF_ATTRIBUTES_OPEN)
    if (leafMatch)
      return {
        name: leafMatch[1],
        attributesBeforeCursor,
      }
  }

  return null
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
        options: getDirectiveCompletionOptions().filter((option) =>
          typeof option.label === 'string'
            ? option.label.startsWith('::') && !option.label.startsWith(':::')
            : false,
        ),
      }
  }

  const match = context.matchBefore(/:::[\w-]*/)

  if (!match) return null
  if (match.from === match.to && !context.explicit) return null

  return {
    from: match.from,
    options: getDirectiveCompletionOptions().filter((option) =>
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
