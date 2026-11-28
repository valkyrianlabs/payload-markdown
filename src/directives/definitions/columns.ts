import type { Heading } from 'mdast'
import type { ContainerDirective } from 'mdast-util-directive'

import type { DirectiveChild, LayoutDirectiveTransformContext } from '../types.js'

import { resolveDirectiveTheme } from '../themes.js'
import { defineDirective } from '../types.js'
import { makeCellDirective } from './cell.js'

function isContainerDirective(node: unknown): node is ContainerDirective {
  return Boolean(
    node &&
      typeof node === 'object' &&
      'type' in node &&
      (node as { type?: string }).type === 'containerDirective',
  )
}

function isHeading(node: DirectiveChild): node is Heading {
  return node.type === 'heading'
}

function isLayoutBoundaryDirective(name: string): boolean {
  return name === 'section' || name === '2col' || name === '3col' || name === 'cell'
}

function isStructuralDirectiveChild(
  node: DirectiveChild,
  context: LayoutDirectiveTransformContext,
): node is ContainerDirective {
  return (
    isContainerDirective(node) &&
    context.isSupportedDirectiveName(node.name) &&
    isLayoutBoundaryDirective(node.name)
  )
}

function resolveCellHeadingDepth(node: ContainerDirective): number {
  return typeof node.data?.vlCellHeadingDepth === 'number' ? node.data.vlCellHeadingDepth : 3
}

function groupGridChildren(
  children: DirectiveChild[],
  cellHeadingDepth: number,
  context: LayoutDirectiveTransformContext,
): DirectiveChild[] {
  const grouped: DirectiveChild[] = []
  let currentCell: DirectiveChild[] = []

  const flushCell = () => {
    if (currentCell.length === 0) return
    grouped.push(makeCellDirective(currentCell))
    currentCell = []
  }

  for (const child of children) {
    if (isStructuralDirectiveChild(child, context)) {
      flushCell()
      grouped.push(child)
      continue
    }

    if (isHeading(child) && child.depth === cellHeadingDepth) flushCell()

    currentCell.push(child)
  }

  flushCell()

  return grouped
}

function createColumnDirective<const Name extends string>(name: Name, columns: 2 | 3) {
  return defineDirective({
    name,
    allowedAttributes: ['cellTheme', 'theme'],
    applyHast(node, config, { groupChildrenIntoCells, mergeClassNames }) {
      const theme = resolveDirectiveTheme(
        'columns',
        typeof node.properties.dataTheme === 'string' ? node.properties.dataTheme : undefined,
        config.themes,
      )
      const cellTheme =
        typeof node.properties.dataCellTheme === 'string' ? node.properties.dataCellTheme : undefined
      const resolvedCellTheme = cellTheme
        ? resolveDirectiveTheme('cell', cellTheme, config.themes)
        : undefined

      for (const child of node.children)
        if (
          child.type === 'element' &&
          child.properties?.dataVlLayout === 'cell' &&
          typeof child.properties.dataTheme !== 'string' &&
          cellTheme
        )
          child.properties.dataTheme = cellTheme

      node.properties.dataTheme = theme.name
      node.properties.className = mergeClassNames(
        theme.hookClassName,
        theme.modifierClassName,
        theme.classes,
        // Columns collapse on the grid's own width, keeping each at least 12rem.
        columns === 2
          ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,max(12rem,calc((100%_-_2rem)/2))),1fr))]'
          : 'grid-cols-[repeat(auto-fill,minmax(min(100%,max(12rem,calc((100%_-_2*2rem)/3))),1fr))]',
      )

      const hasExplicitCells = node.children.some(
        (child) =>
          child.type === 'element' && child.properties?.dataVlLayout === 'cell',
      )

      if (!hasExplicitCells)
        node.children = groupChildrenIntoCells(
          node.children,
          config.columnClassName,
          resolvedCellTheme,
        )
    },
    container: {
      closeLabel: 'endcol',
      closeMarkers: [':::', ':::endcol'],
    },
    editor: {
      detail: 'Layout directive',
      label: `${columns}-column layout`,
      snippet:
        columns === 2
          ? `:::${name}\n\n### ${'${First column}'}\n\n${'${Content}'}\n\n### ${'${Second column}'}\n\n${'${Content}'}\n:::endcol\n${'${}'}`
          : `:::${name}\n\n### ${'${First column}'}\n\n${'${Content}'}\n\n### ${'${Second column}'}\n\n${'${Content}'}\n\n### ${'${Third column}'}\n\n${'${Content}'}\n:::endcol\n${'${}'}`,
    },
    getMdastRenderProperties(node) {
      return {
        dataCellTheme:
          typeof node.attributes?.cellTheme === 'string' ? node.attributes.cellTheme : undefined,
        dataTheme: typeof node.attributes?.theme === 'string' ? node.attributes.theme : 'default',
        dataVlCellHeadingDepth: resolveCellHeadingDepth(node),
      }
    },
    kind: 'grid',
    public: true,
    sanitize: {
      div: ['dataCellTheme', 'dataTheme', 'dataVlCellHeadingDepth'],
    },
    supportsAttributes: true,
    tagName: 'div',
    themeAttributes: {
      cellTheme: 'cell',
      theme: 'columns',
    },
    transformMdast(node, context) {
      const cellHeadingDepth = resolveCellHeadingDepth(node)
      node.children = groupGridChildren(node.children, cellHeadingDepth, context)
    },
  })
}

export const twoColumnDirective = createColumnDirective('2col', 2)
export const threeColumnDirective = createColumnDirective('3col', 3)
export const columnDirectives = [twoColumnDirective, threeColumnDirective] as const
