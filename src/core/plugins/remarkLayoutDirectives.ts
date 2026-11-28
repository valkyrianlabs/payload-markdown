import type { Root } from 'mdast'
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive'
import type { Plugin } from 'unified'

import { visit } from 'unist-util-visit'

import type { LayoutDirectiveTransformContext } from '../../directives/types.js'
import type { MarkdownRenderConfig } from '../../types/core.js'

import { layoutDirectiveRegistry } from '../../directives/registry.js'
import { setDirectiveRenderData } from '../../directives/renderData.js'
import { type DiagnosticFile, reportDiagnostic } from '../diagnostics.js'
import { getDirectiveRenderStore } from '../renderData.js'

type MarkdownDirectiveNode = ContainerDirective | LeafDirective

function isMarkdownDirective(node: unknown): node is MarkdownDirectiveNode {
  return Boolean(
    node &&
      typeof node === 'object' &&
      'type' in node &&
      ['containerDirective', 'leafDirective'].includes(
        (node as { type?: string }).type ?? '',
      ),
  )
}

function isContainerDirective(node: MarkdownDirectiveNode): node is ContainerDirective {
  return node.type === 'containerDirective'
}

function transformDirective(
  node: MarkdownDirectiveNode,
  file: DiagnosticFile,
  context: LayoutDirectiveTransformContext,
) {
  const definition = layoutDirectiveRegistry.get(node.name)

  if (!definition) return
  if (!layoutDirectiveRegistry.receivesLayoutMarker(definition, isContainerDirective(node) ? 'container' : 'leaf'))
    return

  const renderProperties = isContainerDirective(node)
    ? definition.getMdastRenderProperties?.(node)
    : undefined

  if (isContainerDirective(node)) {
    for (const warning of definition.validateMdast?.(node, context) ?? [])
      if (typeof warning === 'string')
        reportDiagnostic(file, warning, { place: node.data?.vlPlace, source: 'directive' })
      else
        reportDiagnostic(file, warning.message, {
          ...(warning.code ? { code: warning.code } : {}),
          place: warning.place ?? node.data?.vlPlace,
          ...(warning.severity ? { severity: warning.severity } : {}),
          source: 'directive',
        })

    definition.transformMdast?.(node, context)
  }

  setDirectiveRenderData(node, definition, renderProperties)
}

export const remarkLayoutDirectives: Plugin<[MarkdownRenderConfig?], Root> = (
  config: MarkdownRenderConfig = {},
) => {
  return (tree: Root, file) => {
    const context: LayoutDirectiveTransformContext = {
      config,
      isSupportedDirectiveName: (name) => layoutDirectiveRegistry.isSupportedDirectiveName(name),
      source: String(file.value ?? ''),
      store: getDirectiveRenderStore(file),
    }

    visit(tree, (node) => {
      if (!isMarkdownDirective(node)) return
      if (!layoutDirectiveRegistry.isSupportedDirectiveName(node.name)) return

      transformDirective(node, file, context)
    })
  }
}
