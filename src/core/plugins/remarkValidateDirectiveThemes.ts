import type { Root } from 'mdast'
import type { ContainerDirective } from 'mdast-util-directive'
import type { Plugin } from 'unified'

import { visit } from 'unist-util-visit'

import type { MarkdownRenderConfig } from '../../types/core.js'

import { layoutDirectiveRegistry } from '../../directives/registry.js'
import { getUnknownThemeDiagnostics } from '../../directives/themeDiagnostics.js'
import { type DiagnosticFile, reportDiagnostic } from '../diagnostics.js'

function isContainerDirective(node: unknown): node is ContainerDirective {
  return Boolean(
    node &&
      typeof node === 'object' &&
      'type' in node &&
      (node as { type?: string }).type === 'containerDirective',
  )
}

function warnUnknownThemes(
  node: ContainerDirective,
  file: DiagnosticFile,
  config: MarkdownRenderConfig,
) {
  const definition = layoutDirectiveRegistry.get(node.name)
  if (!definition) return

  for (const message of getUnknownThemeDiagnostics(definition, node.attributes, config.themes))
    reportDiagnostic(file, message, { code: 'unknown-theme', place: node.data?.vlPlace, source: 'theme' })
}

export const remarkValidateDirectiveThemes: Plugin<[MarkdownRenderConfig?], Root> = (
  config: MarkdownRenderConfig = {},
) => {
  return (tree, file) => {
    visit(tree, (node) => {
      if (!isContainerDirective(node)) return

      warnUnknownThemes(node, file, config)
    })
  }
}
