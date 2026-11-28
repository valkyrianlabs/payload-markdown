import type { ContainerDirective } from 'mdast-util-directive'

import { getDirectiveLabelOrAttribute } from '../labels.js'
import { resolveDirectiveTheme } from '../themes.js'
import { defineDirective } from '../types.js'

export const DEFAULT_TOC_DEPTH = 3
export const DEFAULT_TOC_TITLE = 'On this page'

const TOC_CONTENT_DIAGNOSTIC =
  'Directive "toc" contains authored content; it is rendered after the generated table of contents. Close ":::toc" with ":::" on the next line.'

export function resolveTocDepth(node: ContainerDirective): number {
  const value = node.attributes?.depth
  const parsed = typeof value === 'string' ? Number.parseInt(value, 10) : DEFAULT_TOC_DEPTH

  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 6 ? parsed : DEFAULT_TOC_DEPTH
}

export function resolveTocTitle(node: ContainerDirective): string {
  const title = getDirectiveLabelOrAttribute(node, 'title')

  return title ?? DEFAULT_TOC_TITLE
}

export const tocDirective = defineDirective({
  name: 'toc',
  allowedAttributes: ['depth', 'theme', 'title'],
  applyHast(node, config, { mergeClassNames }) {
    const theme = resolveDirectiveTheme(
      'toc',
      typeof node.properties.dataTheme === 'string' ? node.properties.dataTheme : undefined,
      config.themes,
    )

    node.properties.dataTheme = theme.name
    node.properties.className = mergeClassNames(
      'not-prose',
      // Title reads as a label; entries indent by heading level.
      '[&>p:first-child]:mb-2 [&>p:first-child]:text-xs [&>p:first-child]:font-semibold [&>p:first-child]:uppercase [&>p:first-child]:tracking-[0.18em] [&>p:first-child]:text-(--tw-prose-body)/80',
      '[&_ol]:mt-0 [&_ol]:mb-2 [&_ol]:list-none [&_ol]:p-0 [&_li+li]:mt-1',
      "[&_li[data-toc-level='1']]:pl-4 [&_li[data-toc-level='2']]:pl-8 [&_li[data-toc-level='3']]:pl-12 [&_li[data-toc-level='4']]:pl-16 [&_li[data-toc-level='5']]:pl-20",
      '[&_a]:text-(--tw-prose-body) [&_a]:transition-colors [&_a:hover]:text-[color:var(--pmd-accent-hover,color-mix(in_oklab,#67e8f9_calc(var(--pmd-scheme-dark,1)*100%),#155e75))]',
      theme.hookClassName,
      theme.modifierClassName,
      theme.classes,
    )
  },
  attributeTypes: {
    depth: { type: 'number', max: 6, min: 1 },
  },
  container: {
    labelAttribute: 'title',
  },
  defaultAttributes: {
    depth: String(DEFAULT_TOC_DEPTH),
    title: DEFAULT_TOC_TITLE,
  },
  description: 'Table of contents generated from document headings.',
  editor: {
    detail: 'Docs directive',
    label: 'Table of contents',
    snippet: ':::toc[${On this page}]{\n  depth="${3}"\n}\n:::\n${}',
  },
  getMdastRenderProperties(node) {
    const title = resolveTocTitle(node)

    return {
      ariaLabel: title,
      dataDirective: 'toc',
      dataTheme: typeof node.attributes?.theme === 'string' ? node.attributes.theme : 'default',
      dataTitle: title,
    }
  },
  kind: 'toc',
  lint: {
    close: (frame) => (frame.hasContent ? [TOC_CONTENT_DIAGNOSTIC] : []),
  },
  public: true,
  sanitize: {
    // The generated list (remarkHeadingAnchorsAndToc) indents entries by level.
    li: ['dataTocLevel'],
    nav: ['ariaLabel', 'dataDirective', 'dataTheme', 'dataTitle'],
  },
  supportsAttributes: true,
  tagName: 'nav',
  themeAttributes: {
    theme: 'toc',
  },
  validateAttributes({ attributes }) {
    const warnings: string[] = []

    if (
      typeof attributes.depth === 'string' &&
      (!Number.isInteger(Number.parseInt(attributes.depth, 10)) ||
        Number.parseInt(attributes.depth, 10) < 1 ||
        Number.parseInt(attributes.depth, 10) > 6)
    )
      warnings.push(`Invalid toc depth "${attributes.depth}". Falling back to "${DEFAULT_TOC_DEPTH}".`)

    return warnings
  },
  validateMdast(node) {
    return node.children.length > 0 ? [TOC_CONTENT_DIAGNOSTIC] : []
  },
})
