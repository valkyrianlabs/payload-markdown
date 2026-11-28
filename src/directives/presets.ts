import type { MarkdownDirectivePreset, MarkdownDirectivesConfig } from '../types/core.js'

import { findDirectiveLabelEnd } from './attributes.js'

/**
 * Directive presets: short names for a directive with attributes
 * (`directives.presets: { flags: { use: 'docs-table', attributes: { kind: 'options' } } }`
 * makes `:::flags` and `::flags` valid). A preset is expanded on the directive
 * line before anything else reads it, so the renderer, the editor linter and
 * the close labels treat `:::flags[…]{…}` exactly like
 * `:::docs-table[…]{kind="options" …}`; attributes written on the line win.
 */

export type ResolvedDirectivePresets = ReadonlyMap<string, { attributes: string; use: string }>

const PRESET_NAME_PATTERN = /^[\w-]+$/

function escapeAttributeValue(value: string): string {
  return value.replace(/[\\"&]/g, (char) => `\\${char}`)
}

function serializePresetAttributes(attributes: MarkdownDirectivePreset['attributes']): string {
  return Object.entries(attributes ?? {})
    .filter(([name]) => /^[\w-]+$/.test(name))
    .map(([name, value]) =>
      value === true ? name : value === false ? `${name}="false"` : `${name}="${escapeAttributeValue(String(value))}"`,
    )
    .join(' ')
}

const cache = new WeakMap<object, ResolvedDirectivePresets>()
const EMPTY: ResolvedDirectivePresets = new Map()

/**
 * Valid presets of a config: a name of word characters and dashes that is
 * not already a directive, standing for a registered directive.
 */
export function resolveDirectivePresets(
  config: MarkdownDirectivesConfig | undefined,
  isDirectiveName: (name: string) => boolean,
): ResolvedDirectivePresets {
  const presets = config?.presets
  if (!presets || typeof presets !== 'object') return EMPTY

  const cached = cache.get(presets)
  if (cached) return cached

  const resolved = new Map<string, { attributes: string; use: string }>()

  for (const [name, preset] of Object.entries(presets)) {
    if (!PRESET_NAME_PATTERN.test(name) || isDirectiveName(name)) continue
    if (!preset || typeof preset.use !== 'string' || !isDirectiveName(preset.use)) continue

    resolved.set(name, { attributes: serializePresetAttributes(preset.attributes), use: preset.use })
  }

  cache.set(presets, resolved)

  return resolved
}

/** Problems with configured presets (reported once per render). */
export function getDirectivePresetWarnings(
  config: MarkdownDirectivesConfig | undefined,
  isDirectiveName: (name: string) => boolean,
): string[] {
  const warnings: string[] = []

  for (const [name, preset] of Object.entries(config?.presets ?? {})) {
    if (!PRESET_NAME_PATTERN.test(name))
      warnings.push(`Directive preset "${name}" is ignored: names use letters, digits, "_" and "-".`)
    else if (isDirectiveName(name))
      warnings.push(`Directive preset "${name}" is ignored: "${name}" is already a directive.`)
    else if (!preset || typeof preset.use !== 'string' || !isDirectiveName(preset.use))
      warnings.push(`Directive preset "${name}" is ignored: use must name a directive.`)
  }

  return warnings
}

export type ExpandedDirectiveLine = {
  /** The preset name the line was written with. */
  preset?: string
  text: string
}

/**
 * Rewrites a `:::preset…` or `::preset…` directive line to its base
 * directive, inserting the preset's attributes before the authored ones.
 */
export function expandDirectivePresetLine(text: string, presets: ResolvedDirectivePresets): ExpandedDirectiveLine {
  if (presets.size === 0) return { text }

  const match = text.match(/^(\s*)(:{2,3})([\w-]+)/)
  if (!match) return { text }

  const [whole, indent, colons, name] = match
  const preset = presets.get(name)
  if (!preset) return { text }

  const after = text.slice(whole.length)

  // `:::presetx` is another name; only a label, attributes, space or the end may follow.
  if (after && !/^[\s[{]/.test(after)) return { text }

  const head = `${indent}${colons}${preset.use}`
  let rest = after
  let label = ''

  if (rest.startsWith('[')) {
    const end = findDirectiveLabelEnd(rest)
    if (end < 0) return { preset: name, text: `${head}${rest}` }

    label = rest.slice(0, end + 1)
    rest = rest.slice(end + 1)
  }

  if (!preset.attributes) return { preset: name, text: `${head}${label}${rest}` }

  const trimmed = rest.trimStart()

  if (trimmed.startsWith('{')) {
    const spacing = rest.slice(0, rest.length - trimmed.length)

    return { preset: name, text: `${head}${label}${spacing}{${preset.attributes} ${trimmed.slice(1)}` }
  }

  if (!trimmed) return { preset: name, text: `${head}${label}{${preset.attributes}}` }

  // Unbraced `key=value` attributes (containers only).
  return { preset: name, text: `${head}${label} ${preset.attributes} ${trimmed}` }
}

/** Merges `directives` config layers: presets by name, a later layer wins. */
export function mergeMarkdownDirectivesConfigs(
  ...configs: Array<MarkdownDirectivesConfig | undefined>
): MarkdownDirectivesConfig | undefined {
  const present = configs.filter((config): config is MarkdownDirectivesConfig => Boolean(config?.presets))
  if (present.length === 0) return undefined

  return { presets: Object.assign({}, ...present.map((config) => config.presets)) }
}
