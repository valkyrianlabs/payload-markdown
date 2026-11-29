import type { Element, ElementContent } from 'hast'
import type { ContainerDirective } from 'mdast-util-directive'

import type { DocsReport } from '../docs/model.js'
import type { DirectiveLintReport, DirectiveReport } from '../types.js'

import { DIRECTIVE_BODY_CLASS } from '../../styles/directiveSurface.js'
import { readIdOverride, sanitizeIdOverride } from '../docs/model.js'
import { getDirectiveLabelOrAttribute } from '../labels.js'
import { applyDirectivePalette, getPaletteRenderProperties } from '../palette.js'
import { resolveDirectiveTheme } from '../themes.js'
import { defineDirective } from '../types.js'
import { getBlockIdLintReports } from './related.js'
import { USAGE_FENCE_LANG } from './usage.js'

export const EXCHANGE_NEEDS_PAIR_CODE = 'exchange-needs-pair'
export const EXCHANGE_NEEDS_PAIR_MESSAGE =
  'Directive "exchange" pairs a request with its responses: it needs at least two code blocks directly inside it (it renders the ones it has).'

export const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE', 'CONNECT'] as const

/** Editor-linter state of an open `exchange` frame. */
type ExchangeLintState = { codeBlocks: number }

/** A fence that is a pane: any code block except a `usage` fence (that one is a synopsis block). */
function isPaneFence(node: { lang?: null | string; type: string }): boolean {
  return node.type === 'code' && node.lang !== USAGE_FENCE_LANG
}

function countPaneFences(node: ContainerDirective): number {
  return node.children.filter((child) => isPaneFence(child)).length
}

export type ExchangeBadge = { kind: 'method' | 'status'; text: string; variant: string }

/**
 * The badge a pane title starts with: a three-digit HTTP status (classed by
 * range, `2xx` … `5xx`) or an HTTP method. Anything else has none.
 */
export function getTitleBadge(title: string): ExchangeBadge | undefined {
  const status = /^([1-5])\d\d(?=$|\s)/.exec(title)
  if (status) return { kind: 'status', text: status[0], variant: `${status[1]}xx` }

  const method = /^([A-Z]+)(?=$|\s)/.exec(title)
  if (method && (HTTP_METHODS as readonly string[]).includes(method[1]))
    return { kind: 'method', text: method[1], variant: method[1].toLowerCase() }

  return undefined
}

/** The method of a request block whose first line reads `METHOD /path` (or a URL, or `*`). */
export function getRequestLineMethod(firstLine: string): ExchangeBadge | undefined {
  const match = /^([A-Z]+) +(?:\/|\*|https?:\/\/)/.exec(firstLine.trim())
  if (!match || !(HTTP_METHODS as readonly string[]).includes(match[1])) return undefined

  return { kind: 'method', text: match[1], variant: match[1].toLowerCase() }
}

function hasClass(node: Element, className: string): boolean {
  const value = node.properties.className

  return Array.isArray(value) ? value.includes(className) : value === className
}

function isElement(node: ElementContent): node is Element {
  return node.type === 'element'
}

/** A code block as rendered: a bare `<pre>` or a titled `<figure data-code-figure>`. */
function isCodeBlock(node: ElementContent): node is Element {
  return isElement(node) && (node.tagName === 'pre' || (node.tagName === 'figure' && node.properties.dataCodeFigure !== undefined))
}

function textOf(node: ElementContent): string {
  if (node.type === 'text') return node.value

  return isElement(node) ? node.children.map(textOf).join('') : ''
}

/** Text of the first rendered line of a block (line numbers and prompts left out). */
function getFirstLineText(block: Element): string {
  let found: Element | undefined

  const find = (node: Element) => {
    for (const child of node.children) {
      if (found || !isElement(child)) continue
      if (hasClass(child, 'line')) found = child
      else find(child)
    }
  }

  find(block)

  if (!found) return ''

  return found.children
    .filter((child) => !(isElement(child) && (hasClass(child, 'md-line-number') || hasClass(child, 'md-terminal-prompt'))))
    .map(textOf)
    .join('')
}

function badgeElement(badge: ExchangeBadge): Element {
  return {
    type: 'element',
    children: [{ type: 'text', value: badge.text }],
    properties: {
      className: [`vl-md-exchange-${badge.kind}`, `vl-md-exchange-${badge.kind}--${badge.variant}`],
    },
    tagName: 'span',
  }
}

/**
 * Puts the badge into a titled block's caption: the status or method the
 * title starts with is wrapped (the caption's text is unchanged); a request
 * block's method read from its first line is put in front of the title.
 */
function addBadge(block: Element, request: boolean) {
  if (block.tagName !== 'figure') return

  const caption = block.children.find((child): child is Element => isElement(child) && child.tagName === 'figcaption')
  if (!caption) return

  const title = textOf(caption)
  const badge = getTitleBadge(title)

  if (badge) {
    caption.children = [badgeElement(badge), { type: 'text', value: title.slice(badge.text.length) }]
    return
  }

  const method = request ? getRequestLineMethod(getFirstLineText(block)) : undefined

  if (method) caption.children = [badgeElement(method), { type: 'text', value: ' ' }, ...caption.children]
}

function pane(block: Element, role: 'request' | 'response'): Element {
  return {
    type: 'element',
    children: [block],
    properties: { className: ['vl-md-exchange-pane', `vl-md-exchange-pane--${role}`], dataExchangePane: role },
    tagName: 'div',
  }
}

function div(className: string, children: ElementContent[]): Element {
  return { type: 'element', children, properties: { className: className.split(/\s+/) }, tagName: 'div' }
}

export const exchangeDirective = defineDirective({
  name: 'exchange',
  allowedAttributes: ['id', 'palette', 'theme', 'title'],
  applyHast(node, config, { mergeClassNames, reserveIds }) {
    const title = typeof node.properties.dataTitle === 'string' ? node.properties.dataTitle : undefined
    const requestedId = typeof node.properties.dataExchangeId === 'string' ? node.properties.dataExchangeId : undefined
    const theme = resolveDirectiveTheme(
      'exchange',
      typeof node.properties.dataTheme === 'string' ? node.properties.dataTheme : undefined,
      config.themes,
    )
    const blocks = node.children.filter(isCodeBlock)
    const other = node.children.filter((child) => !isCodeBlock(child) && !(child.type === 'text' && !child.value.trim()))
    const [request, ...responses] = blocks

    blocks.forEach((block, index) => addBadge(block, index === 0))

    delete node.properties.dataExchangeId
    delete node.properties.dataTitle
    node.properties.dataTheme = theme.name
    node.properties.dataPanes = String(blocks.length)
    node.properties.className = mergeClassNames(
      'vl-md-exchange',
      theme.hookClassName,
      theme.modifierClassName,
      theme.classes,
    )

    const override = sanitizeIdOverride(requestedId)
    if (override) node.properties.id = reserveIds([override.id])[0]

    applyDirectivePalette(node, config)

    node.children = [
      // A label, not a heading: it never enters the TOC or the heading ids.
      ...(title
        ? [
            {
              type: 'element' as const,
              children: [{ type: 'text' as const, value: title }],
              properties: { className: ['vl-md-exchange-title', 'not-prose'], dataDirectiveTitle: 'exchange' },
              tagName: 'div',
            },
          ]
        : []),
      ...(other.length > 0 ? [div(`vl-md-exchange-body ${DIRECTIVE_BODY_CLASS}`, other)] : []),
      ...(request
        ? [
            div('vl-md-exchange-panes', [
              pane(request, 'request'),
              ...(responses.length > 0
                ? [div('vl-md-exchange-responses', responses.map((block) => pane(block, 'response')))]
                : []),
            ]),
          ]
        : []),
    ]
  },
  attributeTypes: {
    palette: { type: 'palette' },
  },
  container: {
    labelAttribute: 'title',
  },
  description:
    'Request and response(s): the first code block is the request, the others its responses; side by side when wide, stacked when narrow, with status and method badges read from the block titles.',
  editor: {
    detail: 'Request and response pair',
    label: 'Exchange',
    snippet:
      ':::exchange[${Create a remote}]\n\n```http title="Request"\n${POST /v1/remotes}\n```\n\n```json title="${201 Created}"\n${{ "name": "origin" }}\n```\n\n:::\n${}',
  },
  getMdastRenderProperties(node) {
    const id = node.attributes?.id

    return {
      ...getPaletteRenderProperties(node),
      dataDirective: 'exchange',
      ...(typeof id === 'string' && id.trim() ? { dataExchangeId: id } : {}),
      dataTheme: typeof node.attributes?.theme === 'string' ? node.attributes.theme : 'default',
      dataTitle: getDirectiveLabelOrAttribute(node, 'title'),
    }
  },
  kind: 'exchange',
  lint: {
    block({ frame, node }) {
      const state = frame.state as ExchangeLintState | undefined
      if (state && isPaneFence(node)) state.codeBlocks += 1

      return []
    },
    close(frame) {
      const state = frame.state as ExchangeLintState | undefined
      if (!state || state.codeBlocks >= 2) return []

      return [
        {
          code: EXCHANGE_NEEDS_PAIR_CODE,
          column: frame.column ?? 1,
          line: frame.line,
          message: EXCHANGE_NEEDS_PAIR_MESSAGE,
        } satisfies DirectiveLintReport,
      ]
    },
    open({ attributes, frame }) {
      frame.state = { codeBlocks: 0 } satisfies ExchangeLintState

      return getBlockIdLintReports('exchange', attributes, { column: frame.column ?? 1, line: frame.line })
    },
  },
  public: true,
  sanitize: {
    div: ['dataDirective', 'dataExchangeId', 'dataIconPalette', 'dataPalette', 'dataTheme', 'dataTitle'],
  },
  supportsAttributes: true,
  tagName: 'div',
  themeAttributes: {
    theme: 'exchange',
  },
  validateMdast(node) {
    const id = node.attributes?.id
    // `#id` is checked like related and index do (`invalid-id`); applyHast uses the same slug.
    const idReports: DocsReport[] = []

    readIdOverride(typeof id === 'string' ? id : undefined, 'exchange', node.data?.vlPlace, idReports)

    return [
      ...idReports.map((report): DirectiveReport => ({ code: report.code, message: report.message, place: report.place })),
      ...(countPaneFences(node) >= 2 ? [] : [{ code: EXCHANGE_NEEDS_PAIR_CODE, message: EXCHANGE_NEEDS_PAIR_MESSAGE }]),
    ]
  },
})
