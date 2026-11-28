import type { DirectiveLintFrame, LintMarkdownDirectivesOptions } from './types.js'

import { getExtraIconWarnings, parseIconEntries } from '../icons/entries.js'
import { normalizePayloadMarkdownIconRef } from '../icons/refs.js'
import { collectPaletteNames, formatUnknownPaletteMessage } from '../palettes/diagnostics.js'

/**
 * Helpers shared by the editor linter (diagnostics.ts) and the lint hooks of
 * directive definitions. Nothing here imports the registry.
 */

/** Nearest open frame named `name`, innermost first. */
export function findNearestLintFrame(
  stack: readonly DirectiveLintFrame[],
  name: string,
): DirectiveLintFrame | undefined {
  for (let index = stack.length - 1; index >= 0; --index) {
    const frame = stack[index]
    if (frame.name === name) return frame
  }

  return undefined
}

/** Icon-entry option problems, extra icons, then unknown icon packs (one per entry). */
export function getIconLintDiagnostics(
  directive: string,
  icon: unknown,
  options: LintMarkdownDirectivesOptions,
): string[] {
  if (typeof icon !== 'string') return []

  const { entries, warnings } = parseIconEntries(icon)
  const diagnostics = [...warnings, ...getExtraIconWarnings(directive, entries)]

  if (options.iconPacks)
    for (const entry of entries) {
      const normalized = normalizePayloadMarkdownIconRef(entry.ref)
      if (normalized.icon && !options.iconPacks.includes(normalized.icon.packAlias))
        diagnostics.push(`Unknown icon pack "${normalized.icon.packAlias}".`)
    }

  return diagnostics
}

/** Unknown `palette` / `iconPalette` / icon-entry palettes, when the known palettes are given. */
export function getPaletteLintDiagnostics(
  directive: string,
  allowedAttributes: readonly string[] | undefined,
  attributes: Record<string, unknown> | undefined,
  options: LintMarkdownDirectivesOptions,
): string[] {
  const known = options.palettes
  if (!known) return []

  return collectPaletteNames(allowedAttributes ?? [], attributes)
    .filter((name) => !known.includes(name))
    .map((name) => formatUnknownPaletteMessage(name, directive, known))
}
