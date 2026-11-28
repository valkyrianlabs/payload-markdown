import type { Element, ElementContent } from 'hast'
import type { ContainerDirective } from 'mdast-util-directive'

import { DIRECTIVE_BODY_CLASS } from '../../styles/directiveSurface.js'
import { applyDirectivePalette, getPaletteRenderProperties } from '../palette.js'
import { resolveDirectiveTheme } from '../themes.js'
import { defineDirective } from '../types.js'
import { CARD_BODY_CLASS_NAMES } from './card.js'

const STEP_VARIANTS = ['default', 'cards'] as const
const STEP_CARD_LAYOUTS = ['stack', 'grid'] as const
const STEP_CARD_COLUMNS = ['1', '2', '3', '4', 'auto'] as const

type StepVariant = (typeof STEP_VARIANTS)[number]
type StepCardLayout = (typeof STEP_CARD_LAYOUTS)[number]
type StepCardColumns = (typeof STEP_CARD_COLUMNS)[number]

function isStepVariant(value: unknown): value is StepVariant {
  return typeof value === 'string' && STEP_VARIANTS.includes(value as StepVariant)
}

function isStepCardLayout(value: unknown): value is StepCardLayout {
  return typeof value === 'string' && STEP_CARD_LAYOUTS.includes(value as StepCardLayout)
}

function isStepCardColumns(value: unknown): value is StepCardColumns {
  return typeof value === 'string' && STEP_CARD_COLUMNS.includes(value as StepCardColumns)
}

function resolveStepsVariant(node: ContainerDirective): StepVariant {
  const variant = node.attributes?.variant

  return isStepVariant(variant) ? variant : 'default'
}

function resolveCardStepLayout(node: ContainerDirective): StepCardLayout {
  const layout = node.attributes?.layout

  return isStepCardLayout(layout) ? layout : 'stack'
}

function resolveCardStepColumns(node: ContainerDirective): StepCardColumns {
  const columns = node.attributes?.columns

  return isStepCardColumns(columns) ? columns : '2'
}

function resolveCardStepNumbered(node: ContainerDirective): boolean {
  const numbered = node.attributes?.numbered

  if (numbered === undefined) return true
  if (typeof numbered !== 'string') return true

  return numbered !== 'false'
}

const STEP_CARDS_LIST_CLASS_NAMES =
  'm-0! list-none! gap-4 p-0! [&>li]:m-0! [&>li]:p-0! [&>li]:[font-size:inherit]'

function isElement(node: ElementContent): node is Element {
  return node.type === 'element'
}

function isStepHeading(node: ElementContent): node is Element {
  return isElement(node) && ['h2', 'h3', 'h4'].includes(node.tagName)
}

function makeStep(children: ElementContent[], index: number): Element {
  return {
    type: 'element',
    children: [
      {
        type: 'element',
        children,
        properties: {
          className: [DIRECTIVE_BODY_CLASS],
          dataDirectiveBody: 'step',
        },
        tagName: 'div',
      },
    ],
    properties: {
      className: ['relative'],
      dataStep: String(index + 1),
    },
    tagName: 'li',
  }
}

function makeCardStep(
  children: ElementContent[],
  index: number,
  numbered: boolean,
  stepTheme: ReturnType<typeof resolveDirectiveTheme>,
): Element {
  return {
    type: 'element',
    children: [
      {
        type: 'element',
        children: [
          ...(numbered
            ? [
                {
                  type: 'element' as const,
                  children: [{ type: 'text' as const, value: String(index + 1) }],
                  properties: {
                    className: [
                      'pmd-step-number not-prose mb-3 inline-flex h-8 w-8 items-center justify-center rounded-full border border-current/25 bg-[color:color-mix(in_oklab,rgb(255_255_255/0.1)_calc(var(--pmd-scheme-dark,1)*100%),rgb(0_0_0/0.05))] text-sm font-semibold',
                    ],
                    dataStepNumber: String(index + 1),
                  },
                  tagName: 'span',
                },
              ]
            : []),
          ...children,
        ],
        properties: {
          className: [
            stepTheme.hookClassName,
            stepTheme.modifierClassName,
            stepTheme.classes,
            'h-full',
            CARD_BODY_CLASS_NAMES,
            // The step title sits right under its number badge.
            '[&>.pmd-step-number+*]:mt-0',
          ],
          dataDirectiveBody: 'step',
          dataStepCard: '',
          dataTheme: stepTheme.name,
        },
        tagName: 'article',
      },
    ],
    properties: {
      className: ['list-none'],
      dataStep: String(index + 1),
    },
    tagName: 'li',
  }
}

function groupStepChildren(
  children: ElementContent[],
  columns: StepCardColumns,
  layout: StepCardLayout,
  numbered: boolean,
  variant: StepVariant,
  stepTheme: ReturnType<typeof resolveDirectiveTheme>,
): ElementContent[] {
  const groups: ElementContent[][] = []
  let current: ElementContent[] = []
  const makeStepElement =
    variant === 'cards'
      ? (group: ElementContent[], index: number) => makeCardStep(group, index, numbered, stepTheme)
      : makeStep
  // Same container-width columns as `:::cards` (see cardGridColumnClasses).
  const gridColumnsClassNames: Record<StepCardColumns, string> = {
    '1': 'grid-cols-1',
    '2': 'grid-cols-[repeat(auto-fill,minmax(min(100%,max(14rem,calc((100%_-_2rem)/2))),1fr))]',
    '3': 'grid-cols-[repeat(auto-fill,minmax(min(100%,max(14rem,calc((100%_-_2*2rem)/3))),1fr))]',
    '4': 'grid-cols-[repeat(auto-fill,minmax(min(100%,max(14rem,calc((100%_-_3*2rem)/4))),1fr))]',
    auto: 'grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))]',
  }

  for (const child of children) {
    if (isStepHeading(child) && current.length > 0) {
      groups.push(current)
      current = [child]
      continue
    }

    current.push(child)
  }

  if (current.length > 0) groups.push(current)

  return [
    {
      type: 'element',
      children: groups.map(makeStepElement),
      properties: {
        // Step lists are structure, not prose lists: the `!` resets win over
        // Typography's list styles and the renderer's list spacing.
        className:
          variant === 'cards'
            ? layout === 'grid'
              ? [STEP_CARDS_LIST_CLASS_NAMES, 'grid', gridColumnsClassNames[columns]]
              : [STEP_CARDS_LIST_CLASS_NAMES, 'flex flex-col']
            : [
                'm-0! list-decimal pl-6! [&>li]:my-0! [&>li]:pl-4! [&>li+li]:mt-6! [&>li]:[font-size:inherit] [&>li]:marker:font-semibold',
              ],
      },
      tagName: 'ol',
    },
  ]
}

export const stepsDirective = defineDirective({
  name: 'steps',
  allowedAttributes: ['columns', 'layout', 'numbered', 'palette', 'stepTheme', 'theme', 'variant'],
  applyHast(node, config, { mergeClassNames }) {
    const variant =
      typeof node.properties.dataVariant === 'string' && isStepVariant(node.properties.dataVariant)
        ? node.properties.dataVariant
        : 'default'
    const layout =
      typeof node.properties.dataLayout === 'string' && isStepCardLayout(node.properties.dataLayout)
        ? node.properties.dataLayout
        : 'stack'
    const columns =
      typeof node.properties.dataColumns === 'string' && isStepCardColumns(node.properties.dataColumns)
        ? node.properties.dataColumns
        : '2'
    const numbered = node.properties.dataNumbered !== 'false'
    const theme = resolveDirectiveTheme(
      'steps',
      typeof node.properties.dataTheme === 'string' ? node.properties.dataTheme : undefined,
      config.themes,
    )
    const stepTheme = resolveDirectiveTheme(
      'card',
      typeof node.properties.dataStepTheme === 'string'
        ? node.properties.dataStepTheme
        : undefined,
      config.themes,
    )

    node.properties.dataTheme = theme.name
    applyDirectivePalette(node, config)
    node.properties.className = mergeClassNames(
      theme.hookClassName,
      theme.modifierClassName,
      theme.classes,
    )
    node.children = groupStepChildren(node.children, columns, layout, numbered, variant, stepTheme)
  },
  attributeTypes: {
    palette: { type: 'palette' },
  },
  attributeValues: {
    columns: STEP_CARD_COLUMNS,
    layout: STEP_CARD_LAYOUTS,
    numbered: ['true', 'false'],
    variant: STEP_VARIANTS,
  },
  container: {},
  description: 'Structured ordered flow for tutorials and install steps.',
  editor: {
    detail: 'Docs directive',
    label: 'Steps',
    snippet: ':::steps\n\n### ${Step title}\n\n${Content}\n\n:::\n${}',
    snippets: [
      {
        detail: 'Docs directive',
        label: 'Steps cards stack',
        snippet:
          ':::steps {variant="cards" layout="stack" numbered}\n\n### ${Step title}\n\n${Content}\n\n:::\n${}',
      },
      {
        detail: 'Docs directive',
        label: 'Steps cards grid',
        snippet:
          ':::steps {variant="cards" layout="grid" columns="${2}" numbered}\n\n### ${First step}\n\n${Content}\n\n### ${Second step}\n\n${Content}\n\n:::\n${}',
      },
    ],
  },
  getMdastRenderProperties(node) {
    const variant = resolveStepsVariant(node)
    const layout = resolveCardStepLayout(node)
    const numbered = resolveCardStepNumbered(node)
    const columns = resolveCardStepColumns(node)

    return {
      ...getPaletteRenderProperties(node),
      dataColumns: variant === 'cards' && layout === 'grid' ? columns : undefined,
      dataDirective: 'steps',
      dataLayout: variant === 'cards' ? layout : undefined,
      dataNumbered: variant === 'cards' ? String(numbered) : undefined,
      dataStepTheme:
        typeof node.attributes?.stepTheme === 'string' ? node.attributes.stepTheme : undefined,
      dataTheme: typeof node.attributes?.theme === 'string' ? node.attributes.theme : 'default',
      dataVariant: variant === 'default' ? undefined : variant,
    }
  },
  kind: 'steps',
  public: true,
  sanitize: {
    section: [
      'dataColumns',
      'dataDirective',
      'dataIconPalette',
      'dataLayout',
      'dataNumbered',
      'dataPalette',
      'dataStepTheme',
      'dataTheme',
      'dataVariant',
    ],
  },
  supportsAttributes: true,
  tagName: 'section',
  themeAttributes: {
    stepTheme: 'card',
    theme: 'steps',
  },
  validateAttributes({ attributes }) {
    const warnings: string[] = []

    if (typeof attributes.variant === 'string' && !isStepVariant(attributes.variant))
      warnings.push(
        `Unsupported steps variant "${attributes.variant}". Falling back to "default".`,
      )
    if (typeof attributes.layout === 'string' && !isStepCardLayout(attributes.layout))
      warnings.push(`Unsupported steps layout "${attributes.layout}". Falling back to "stack".`)
    if (typeof attributes.columns === 'string' && !isStepCardColumns(attributes.columns))
      warnings.push(`Invalid steps columns "${attributes.columns}". Falling back to "2".`)
    if (
      typeof attributes.numbered === 'string' &&
      attributes.numbered !== 'true' &&
      attributes.numbered !== 'false'
    )
      warnings.push(
        `Invalid steps numbered value "${attributes.numbered}". Falling back to "true".`,
      )

    return warnings
  },
})
