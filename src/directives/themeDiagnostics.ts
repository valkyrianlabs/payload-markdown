import type { MarkdownDirectiveThemes } from '../types/core.js'
import type { LayoutDirectiveDefinition } from './types.js'

import { getDirectiveFallbackThemeName, hasDirectiveTheme } from './themes.js'

/**
 * "Unknown theme" diagnostics for a directive's theme attributes. Shared by
 * the renderer (remarkValidateDirectiveThemes) and the editor linter, so both
 * report the same messages.
 */
export function getUnknownThemeDiagnostics(
  definition: LayoutDirectiveDefinition,
  attributes: null | Record<string, unknown> | undefined,
  themes: MarkdownDirectiveThemes | undefined,
): string[] {
  if (!definition.themeAttributes) return []

  const diagnostics: string[] = []

  for (const [attribute, groupName] of Object.entries(definition.themeAttributes)) {
    if (!groupName) continue

    const value = attributes?.[attribute]
    if (typeof value !== 'string' || !value.trim()) continue
    if (hasDirectiveTheme(groupName, value, themes)) continue

    const label = attribute === 'theme' ? 'theme' : attribute
    const hint = definition.unknownThemeHint?.(attribute, value)

    diagnostics.push(
      `Unknown ${label} "${value}" on "${definition.name}". Falling back to "${getDirectiveFallbackThemeName(groupName, themes)}".${hint ? ` ${hint}` : ''}`,
    )
  }

  return diagnostics
}
