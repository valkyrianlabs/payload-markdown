import type { ContainerDirective } from 'mdast-util-directive'

import type { DocsField, StandaloneEntryModel } from '../docs/model.js'
import type { LayoutDirectiveTransformContext } from '../types.js'
import type { DocsTableLintState, EntryLintState } from './docsTable.js'

import { applyStandaloneEntryHast } from '../docs/hast.js'
import {
  ENTRY_STORE_KEY,
  getCachedModel,
  isEntryDirective,
  prepareEntryNode,
  pushStore,
  readEntrySource,
  readStore,
  setCachedModel,
} from '../docs/mdast.js'
import { buildStandaloneEntryModel, ENTRY_RESERVED_ATTRIBUTES } from '../docs/model.js'
import { referenceLabelToText } from '../docs/text.js'
import { getPaletteRenderProperties } from '../palette.js'
import { defineDirective } from '../types.js'
import { getLintFramePlace, toLintReports } from './docsTable.js'

/** Field attributes the editor suggests; any other attribute is a field too. */
export const ENTRY_FIELD_ATTRIBUTES = ['summary', 'type', 'default', 'required', 'since', 'deprecated', 'aliases', 'args', 'shipped'] as const

function isRow(node: ContainerDirective): boolean {
  return Boolean(node.data?.vlDocsRow)
}

function getModel(node: ContainerDirective, context: LayoutDirectiveTransformContext): StandaloneEntryModel {
  const cached = getCachedModel<StandaloneEntryModel>(node)
  if (cached) return cached

  const model = buildStandaloneEntryModel(
    readEntrySource(node, context.source, context.store),
    node.children.filter(isEntryDirective).length,
    context.config.docs,
  )
  setCachedModel(node, model)

  return model
}

function toStringAttributes(attributes: Record<string, boolean | string>): Record<string, string> {
  return Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key, String(value)]))
}

export const entryDirective = defineDirective({
  name: 'entry',
  allowedAttributes: [...ENTRY_RESERVED_ATTRIBUTES.filter((name) => name !== 'class'), ...ENTRY_FIELD_ATTRIBUTES],
  applyHast(node, config, helpers) {
    const model = readStore<StandaloneEntryModel>(helpers.store, ENTRY_STORE_KEY, node.properties.dataVlDocsStandalone)
    if (model) applyStandaloneEntryHast(node, model, model.entry.place, config, helpers)
  },
  attributeTypes: {
    kind: { type: 'docsKind' },
    open: { type: 'boolean' },
    palette: { type: 'palette' },
    required: { type: 'boolean' },
  },
  container: {},
  description:
    'One documented thing (a command, option, config key, endpoint, …): a row inside :::docs-table (nested entries are child rows), or a reference block of its own. Attributes other than kind, fact, id, open, theme and palette are fields.',
  editor: {
    detail: 'Reference entry',
    label: 'Entry',
    snippet: ':::entry[${Name}]{type="${string}"}\n${Summary.}\n\n${Details.}\n:::\n${}',
  },
  getMdastRenderProperties(node) {
    if (isRow(node)) return {}

    return {
      ...getPaletteRenderProperties(node),
      dataTheme: typeof node.attributes?.theme === 'string' ? node.attributes.theme : undefined,
    }
  },
  kind: 'entry',
  lint: {
    close(frame, { options }) {
      const state = frame.state as EntryLintState | undefined
      if (!state || state.row) return []

      return toLintReports(buildStandaloneEntryModel(state.source, state.childCount, options.docs).diagnostics)
    },
    open({ attributes, frame, label, rawLabel, stack }) {
      const parent = stack[stack.length - 1]
      const name = (rawLabel === undefined ? label : referenceLabelToText(rawLabel)) ?? ''
      const source = { name, attributes: toStringAttributes(attributes), children: [], place: getLintFramePlace(frame) }
      const parentEntry = parent?.name === 'entry' ? (parent.state as EntryLintState | undefined) : undefined
      let row = false

      if (parent?.name === 'docs-table') {
        ;(parent.state as DocsTableLintState | undefined)?.source.entries.push(source)
        row = true
      } else if (parentEntry) {
        parentEntry.childCount += 1

        if (parentEntry.row) {
          parentEntry.source.children.push(source)
          row = true
        }
      }

      const state: EntryLintState = { childCount: 0, row, source }

      frame.state = state
      return []
    },
  },
  openAttributes: true,
  public: true,
  sanitize: {
    div: ['dataPalette', 'dataTheme', 'dataVlDocsStandalone'],
  },
  supportsAttributes: true,
  tagName: 'div',
  themeAttributes: {
    theme: 'entry',
  },
  transformMdast(node, context) {
    if (isRow(node)) return

    const model = getModel(node, context)
    const index = pushStore(context.store, ENTRY_STORE_KEY, model)

    prepareEntryNode(
      node,
      { dataVlDocsStandalone: String(index) },
      [...model.fields, ...(model.summary?.origin === 'attribute' ? [['summary', model.summary] as [string, DocsField]] : [])],
      model.summary?.origin === 'body',
    )
  },
  validateMdast(node, context) {
    if (isRow(node)) return []

    return getModel(node, context).diagnostics
  },
})
