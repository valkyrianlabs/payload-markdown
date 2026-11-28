import type { ContainerDirective } from 'mdast-util-directive'

import { DIRECTIVE_BODY_CLASS } from '../../styles/directiveSurface.js'
import { getDirectiveLabelOrAttribute } from '../labels.js'
import { applyDirectivePalette, getPaletteRenderProperties } from '../palette.js'
import { resolveDirectiveTheme } from '../themes.js'
import { defineDirective } from '../types.js'

const DEFAULT_DETAILS_TITLE = 'Details'

function getTitle(node: ContainerDirective): string {
  const title = getDirectiveLabelOrAttribute(node, 'title')

  return title ?? DEFAULT_DETAILS_TITLE
}

export const detailsDirective = defineDirective({
  name: 'details',
  allowedAttributes: ['open', 'palette', 'theme', 'title'],
  applyHast(node, config, { mergeClassNames }) {
    const title = typeof node.properties.dataTitle === 'string' ? node.properties.dataTitle : DEFAULT_DETAILS_TITLE
    const theme = resolveDirectiveTheme(
      'details',
      typeof node.properties.dataTheme === 'string' ? node.properties.dataTheme : undefined,
      config.themes,
    )
    const children = node.children

    node.properties.dataTheme = theme.name
    applyDirectivePalette(node, config)
    node.properties.className = mergeClassNames(
      theme.hookClassName,
      theme.modifierClassName,
      theme.classes,
    )

    node.children = [
      {
        type: 'element',
        children: [{ type: 'text', value: title }],
        properties: {
          className: [
            'not-prose ml-4 cursor-pointer list-outside text-sm font-semibold tracking-wide transition-colors hover:text-(--tw-prose-headings) marker:text-(--tw-prose-captions)',
          ],
        },
        tagName: 'summary',
      },
      {
        type: 'element',
        children,
        properties: {
          className: ['mt-3', DIRECTIVE_BODY_CLASS],
          dataDirectiveBody: 'details',
        },
        tagName: 'div',
      },
    ]
  },
  attributeTypes: {
    open: { type: 'boolean' },
    palette: { type: 'palette' },
  },
  container: {
    labelAttribute: 'title',
  },
  defaultAttributes: {
    title: DEFAULT_DETAILS_TITLE,
  },
  description: 'Native disclosure block for optional details.',
  editor: {
    detail: 'Static directive',
    label: 'Details',
    snippet: ':::details[${Details}]\n${Content}\n:::\n${}',
  },
  getMdastRenderProperties(node) {
    return {
      ...getPaletteRenderProperties(node),
      dataDirective: 'details',
      dataTheme: typeof node.attributes?.theme === 'string' ? node.attributes.theme : 'default',
      dataTitle: getTitle(node),
      open: node.attributes?.open === 'true',
    }
  },
  kind: 'details',
  public: true,
  sanitize: {
    details: ['dataDirective', 'dataIconPalette', 'dataPalette', 'dataTheme', 'dataTitle', 'open'],
  },
  supportsAttributes: true,
  tagName: 'details',
  themeAttributes: {
    theme: 'details',
  },
})
