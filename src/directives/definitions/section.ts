import { applyDirectivePalette, getPaletteRenderProperties } from '../palette.js'
import { resolveDirectiveTheme } from '../themes.js'
import { defineDirective } from '../types.js'

export const sectionDirective = defineDirective({
  name: 'section',
  allowedAttributes: ['palette', 'theme'],
  applyHast(node, config, { mergeClassNames }) {
    const theme = resolveDirectiveTheme(
      'section',
      typeof node.properties.dataTheme === 'string' ? node.properties.dataTheme : undefined,
      config.themes,
    )

    node.properties.dataTheme = theme.name
    applyDirectivePalette(node, config)
    node.properties.className = mergeClassNames(
      '[&>:first-child]:mt-0 [&>:last-child]:mb-0',
      theme.hookClassName,
      theme.modifierClassName,
      theme.classes,
      config.sectionClassName,
    )
  },
  attributeTypes: {
    palette: { type: 'palette' },
  },
  container: {
    closeMarkers: [':::', ':::end', ':::endsection'],
  },
  editor: {
    detail: 'Layout directive',
    label: 'Layout section',
    snippet: ':::section\n${Content}\n:::endsection\n${}',
  },
  getMdastRenderProperties(node) {
    return {
      ...getPaletteRenderProperties(node),
      dataTheme: typeof node.attributes?.theme === 'string' ? node.attributes.theme : 'default',
    }
  },
  kind: 'section',
  public: true,
  sanitize: {
    section: ['dataIconPalette', 'dataPalette', 'dataTheme'],
  },
  supportsAttributes: true,
  tagName: 'section',
  themeAttributes: {
    theme: 'section',
  },
})
