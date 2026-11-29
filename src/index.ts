import type { Block, CollectionConfig, Config, Field, Plugin } from 'payload'

import type { MarkdownEditorDirectiveConfig } from './editor/directiveConfig.js'
import type { PayloadMarkdownResolvedSettings } from './runtime/index.js'
import type {
  MarkdownFieldOptions,
  PayloadMarkdownAppearanceOptions,
  PayloadMarkdownCollectionConfig,
  PayloadMarkdownConfig,
} from './types.js'

import { createAppearanceGlobal, resolveAppearanceOptions } from './appearance/config.js'
import { attachAppearancePayload, clearAppearance, registerAppearance } from './appearance/runtime.js'
import { createMarkdownBlock, MarkdownBlock } from './blocks/MarkdownBlock/config.js'
import { resolveEffectiveMarkdownBlockParams } from './blocks/MarkdownBlock/params.js'
import { DEFAULT_CODE_LANGS } from './core/codeToHtml.js'
import {
  DEFAULT_CALLOUT_THEMES,
  DEFAULT_CARD_THEMES,
  DEFAULT_CARDS_THEMES,
  DEFAULT_CELL_THEMES,
  DEFAULT_COLUMNS_THEMES,
  DEFAULT_DETAILS_THEMES,
  DEFAULT_DOCS_TABLE_THEMES,
  DEFAULT_ENTRY_THEMES,
  DEFAULT_EXCHANGE_THEMES,
  DEFAULT_INDEX_THEMES,
  DEFAULT_RELATED_THEMES,
  DEFAULT_SECTION_THEMES,
  DEFAULT_STEPS_THEMES,
  DEFAULT_TAB_THEMES,
  DEFAULT_TABS_THEMES,
  DEFAULT_TOC_THEMES,
} from './directives/themes.js'
import {
  createEditorDirectiveConfig,
  PAYLOAD_MARKDOWN_ADMIN_CUSTOM_KEY,
} from './editor/directiveConfig.js'
import { DEFAULT_MARKDOWN_MAX_LENGTH, markdownField } from './field/MarkdownField/config.js'
import { DEFAULT_PALETTES } from './palettes/index.js'
import {
  clearPayloadMarkdownSettings,
  PAYLOAD_MARKDOWN_CONFIG_CUSTOM_KEY,
  resolveMarkdownBlockDefaults,
  resolveMarkdownFieldDefaults,
  setPayloadMarkdownSettings,
} from './runtime/index.js'

function ensureMarkdownBlock(config: Config, block: Block) {
  const blocks = config.blocks ?? []
  const alreadyExists = blocks.some((entry) => entry.slug === block.slug)
  if (alreadyExists) return

  // Copy-on-write: never mutate the caller's config arrays (CORE-18).
  config.blocks = [...blocks, block]
}

function withEditorConfig(
  fieldOptions: Omit<MarkdownFieldOptions, 'name'> | undefined,
  editorConfig: MarkdownEditorDirectiveConfig,
): Omit<MarkdownFieldOptions, 'name'> {
  return {
    ...(fieldOptions ?? {}),
    admin: {
      ...(fieldOptions?.admin ?? {}),
      custom: {
        ...(fieldOptions?.admin?.custom ?? {}),
        [PAYLOAD_MARKDOWN_ADMIN_CUSTOM_KEY]: editorConfig,
      },
    },
  }
}

function withMarkdownField(
  collection: CollectionConfig,
  fieldName: string,
  fieldOptions?: Omit<MarkdownFieldOptions, 'name'>,
): CollectionConfig {
  const alreadyExists = collection.fields.some(
    (field) => 'name' in field && field.name === fieldName,
  )

  if (alreadyExists) return collection

  return {
    ...collection,
    fields: [
      ...collection.fields,
      markdownField({
        name: fieldName,
        label: 'Markdown',
        ...(fieldOptions || {}),
      }),
    ],
  }
}

/**
 * Returns `fields` with `block` added to every reachable blocks field. Field
 * objects and arrays on the modified paths are copied; the caller's objects
 * are never mutated (CORE-18).
 */
function withBlockInstalled(fields: Field[], block: Block): Field[] {
  let changed = false

  const next = fields.map((field): Field => {
    let updated: Field = field

    if (field.type === 'blocks') {
      const blocks = field.blocks ?? []

      if (!blocks.some((entry) => entry.slug === block.slug)) {
        updated = { ...field, blocks: [...blocks, block] }
      }
    }

    if ('fields' in updated && Array.isArray(updated.fields)) {
      const nestedFields = withBlockInstalled(updated.fields, block)
      if (nestedFields !== updated.fields) updated = { ...updated, fields: nestedFields } as Field
    }

    if (updated.type === 'tabs' && Array.isArray(updated.tabs)) {
      let tabsChanged = false
      const tabs = updated.tabs.map((tab) => {
        if (!('fields' in tab) || !Array.isArray(tab.fields)) return tab

        const tabFields = withBlockInstalled(tab.fields, block)
        if (tabFields === tab.fields) return tab

        tabsChanged = true
        return { ...tab, fields: tabFields }
      })

      if (tabsChanged) updated = { ...updated, tabs }
    }

    if (updated !== field) changed = true

    return updated
  })

  return changed ? next : fields
}

function withMarkdownBlockInCollectionBlocks(
  collection: CollectionConfig,
  block: Block,
): CollectionConfig {
  const fields = withBlockInstalled(collection.fields, block)

  return fields === collection.fields ? collection : { ...collection, fields }
}

function collectionHasBlocksField(fields: Field[]): boolean {
  for (const field of fields) {
    if (field.type === 'blocks') return true

    if ('fields' in field && Array.isArray(field.fields))
      if (collectionHasBlocksField(field.fields)) return true

    if (field.type === 'tabs' && Array.isArray(field.tabs))
      for (const tab of field.tabs)
        if ('fields' in tab && Array.isArray(tab.fields))
          if (collectionHasBlocksField(tab.fields)) return true
  }

  return false
}

function resolveCollectionInstallBehavior(
  collection: CollectionConfig,
  collectionOptions: PayloadMarkdownCollectionConfig | true,
) {
  const hasBlocksField = collectionHasBlocksField(collection.fields)

  if (collectionOptions === true) {
    return {
      fieldName: 'content',
      fieldOptions: undefined,
      installField: !hasBlocksField,
      installIntoBlocks: hasBlocksField,
    }
  }

  return {
    fieldName: collectionOptions.fieldName || 'content',
    fieldOptions: collectionOptions.field,
    installField: collectionOptions.installField ?? !hasBlocksField,
    installIntoBlocks: collectionOptions.installIntoBlocks ?? hasBlocksField,
  }
}

/**
 * The markdown block for one install scope (global or a collection): its
 * editor gets the scope's themes and icon packs, and its params pre-fill from
 * the scope's effective block defaults.
 */
function createMarkdownBlockForScope(
  collectionSlug: string | undefined,
  settings: PayloadMarkdownResolvedSettings,
) {
  const blockDefaults = resolveMarkdownBlockDefaults(collectionSlug, settings)

  return createMarkdownBlock(
    createEditorDirectiveConfig(blockDefaults, settings.appearanceSlug),
    resolveEffectiveMarkdownBlockParams(blockDefaults),
  )
}

export const payloadMarkdown =
  (pluginOptions: PayloadMarkdownConfig = {}): Plugin =>
  (incomingConfig: Config): Config => {
    const config = { ...incomingConfig }

    if (pluginOptions.enabled === false) {
      // A disabled plugin must not leave a previous configuration's render
      // defaults active (CORE-18).
      clearPayloadMarkdownSettings()
      clearAppearance()
      return config
    }

    // Opt-in runtime palettes: the "Markdown Appearance" global, readable by
    // renders through the Payload instance captured at init.
    const appearance = resolveAppearanceOptions(pluginOptions.appearance)

    if (appearance) {
      // Registered even when the app defines the global itself.
      registerAppearance({ slug: appearance.slug, ttl: appearance.cacheTtl })

      const globals = config.globals ?? []

      if (!globals.some((global) => global.slug === appearance.slug))
        config.globals = [...globals, createAppearanceGlobal(appearance)]

      const incomingOnInit = config.onInit

      config.onInit = async (payload) => {
        attachAppearancePayload(payload)
        await incomingOnInit?.(payload)
      }
    } else {
      clearAppearance()
    }

    // The settings are owned by the config being built: a frozen snapshot on
    // its server-only `custom`, also registered process-wide (shared by every
    // installed copy of this package) for renderers without an explicit
    // settings source. The last built config wins the registry.
    const settings = setPayloadMarkdownSettings(pluginOptions)

    config.custom = { ...(config.custom ?? {}), [PAYLOAD_MARKDOWN_CONFIG_CUSTOM_KEY]: settings }

    // The admin editor gets the resolved theme names and icon pack aliases
    // for its scope through field.admin.custom (CORE-8), computed from the
    // settings this config owns.
    ensureMarkdownBlock(
      config,
      createMarkdownBlockForScope(undefined, settings),
    )

    if (!pluginOptions.collections || !config.collections) return config

    // Widened to string keys: collection.slug is a plain string here.
    const collectionOptionsBySlug: Partial<Record<string, PayloadMarkdownCollectionConfig | true>> =
      pluginOptions.collections

    config.collections = config.collections.map((collection) => {
      const collectionOptions = collectionOptionsBySlug[collection.slug]
      if (!collectionOptions) return collection

      const resolved = resolveCollectionInstallBehavior(collection, collectionOptions)
      let next = collection

      if (resolved.installIntoBlocks)
        next = withMarkdownBlockInCollectionBlocks(
          next,
          createMarkdownBlockForScope(collection.slug, settings),
        )

      if (resolved.installField)
        next = withMarkdownField(
          next,
          resolved.fieldName,
          withEditorConfig(
            resolved.fieldOptions,
            createEditorDirectiveConfig(
              resolveMarkdownFieldDefaults(collection.slug, settings),
              settings.appearanceSlug,
            ),
          ),
        )

      return next
    })

    return config
  }

/**
 * Palettes managed in the "Markdown Appearance" global (`appearance` option),
 * cached per process. `MarkdownRenderer` loads them itself; pass the result as
 * `runtimePalettes` to `renderMarkdown` to render with them elsewhere.
 */
export { loadAppearancePalettes as loadMarkdownPalettes } from './appearance/runtime.js'
export {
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
  DEFAULT_INDEX_THEMES,
  DEFAULT_MARKDOWN_MAX_LENGTH,
  DEFAULT_PALETTES,
  DEFAULT_RELATED_THEMES,
  DEFAULT_SECTION_THEMES,
  DEFAULT_STEPS_THEMES,
  DEFAULT_TAB_THEMES,
  DEFAULT_TABS_THEMES,
  DEFAULT_TOC_THEMES,
  MarkdownBlock,
  markdownField,
}
export type { MarkdownFieldOptions, PayloadMarkdownAppearanceOptions, PayloadMarkdownConfig }
export type {
  MarkdownCodeConfig,
  MarkdownColorScheme,
  MarkdownDirectivePreset,
  MarkdownDirectivesConfig,
  MarkdownDirectiveTheme,
  MarkdownDirectiveThemeGroup,
  MarkdownDirectiveThemes,
  MarkdownDocsConfig,
  MarkdownDocsFieldRender,
  MarkdownDocsKind,
  MarkdownDocsKindField,
  MarkdownPalette,
  MarkdownPaletteColors,
  MarkdownPalettes,
  MarkdownResolveConfig,
  MarkdownResolvedPage,
  MarkdownResolvedRef,
  PayloadMarkdownIconPack,
  PayloadMarkdownIconsConfig,
} from './types/core.js'
