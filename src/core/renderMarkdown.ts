import type { Element, Parent, Root, RootContent } from 'hast'

import { fromHtml } from 'hast-util-from-html'
import { toString } from 'hast-util-to-string'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import rehypeStringify from 'rehype-stringify'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'

import type { HeadingAnchor } from '../directives/headingAnchors.js'
import type { MarkdownRenderConfig, RenderMarkdownOptions, RenderMarkdownResult } from '../types/core.js'
import type { DiagnosticFile, DiagnosticPlace, RenderDiagnostic } from './diagnostics.js'
import type { DocEntry, MarkdownLink } from './renderData.js'

import { inlineDirectiveHandlers } from '../directives/inline/hast.js'
import { resolveRenderMarkdownOptions } from './codeConfig.js'
import { CODE_META_PROPERTY, parseCodeMeta } from './codeMeta.js'
import { highlightCode } from './codeToHtml.js'
import { reportDiagnostic, toRenderDiagnostic } from './diagnostics.js'
import { rehypeApplyLayoutClasses } from './plugins/rehypeApplyLayoutClasses.js'
import { rehypeCodeFigures } from './plugins/rehypeCodeFigures.js'
import { rehypeContentLayout } from './plugins/rehypeContentLayout.js'
import { rehypeResolveIcons } from './plugins/rehypeResolveIcons.js'
import { rehypeStripAuthoredInlineStyles } from './plugins/rehypeStripAuthoredInlineStyles.js'
import {
  createPipelineNonce,
  rehypeMarkPipelineElements,
  rehypeTrustBoundary,
} from './plugins/rehypeTrustBoundary.js'
import { remarkCodeFences } from './plugins/remarkCodeFences.js'
import { remarkCollectRenderData } from './plugins/remarkCollectRenderData.js'
import { remarkCompileLayouts } from './plugins/remarkCompileLayouts.js'
import { remarkDirectiveLines } from './plugins/remarkDirectiveLines.js'
import { remarkHeadingAnchorsAndToc } from './plugins/remarkHeadingAnchorsAndToc.js'
import { remarkInlineDirectives } from './plugins/remarkInlineDirectives.js'
import { remarkLayoutDirectives } from './plugins/remarkLayoutDirectives.js'
import { remarkValidateDirectiveThemes } from './plugins/remarkValidateDirectiveThemes.js'
import { remarkValidatePalettes } from './plugins/remarkValidatePalettes.js'
import { getRenderData, getRenderEntries } from './renderData.js'
import { sanitizeSchema } from './sanitizeSchema.js'

function extractCodeLanguage(
  className?: Array<number | string> | boolean | null | number | string  ,
): string | undefined {
  const classes =
    typeof className === 'string'
      ? className.split(/\s+/)
      : Array.isArray(className)
        ? className
        : []

  return classes
    .find((c): c is string => typeof c === 'string' && c.startsWith('language-'))
    ?.slice(9)
}

function isElement(node: RootContent): node is Element {
  return node.type === 'element'
}

function isPreElement(node: RootContent): node is Element {
  return isElement(node) && node.tagName === 'pre'
}

function hasChildren(node: unknown): node is Parent {
  return Boolean(node && typeof node === 'object' && 'children' in node)
}

function findCodeChild(node: Element): Element | undefined {
  return node.children.find(
    (child): child is Element => child.type === 'element' && child.tagName === 'code',
  )
}

function parseHtmlFragment(html: string): RootContent[] {
  const fragment = fromHtml(html, { fragment: true })
  return fragment.children
}

type CodeDiagnostic = {
  code?: string
  place?: DiagnosticPlace
  reason: string
  severity: 'info' | 'warning'
}

function rehypeShikiCodeBlocks(options: RenderMarkdownOptions = {}) {
  return async function transformer(tree: Root, file: DiagnosticFile): Promise<void> {
    const work: Array<Promise<CodeDiagnostic[]>> = []

    visit(tree, 'element', (node, index, parent) => {
      if (typeof index !== 'number' || !hasChildren(parent) || !isPreElement(node)) return

      const codeNode = findCodeChild(node)
      if (!codeNode) return

      const code = toString(codeNode)
      const lang = extractCodeLanguage(codeNode.properties?.className)
      const start = node.position?.start
      const place = start ? { column: start.column, line: start.line } : undefined
      // Fence meta, set on the code element at the mdast stage (remarkCodeFences). Raw
      // HTML cannot carry it: rehypeTrustBoundary strips reserved data-* properties.
      const rawMeta = codeNode.properties?.[CODE_META_PROPERTY]
      const parsedMeta = typeof rawMeta === 'string' ? parseCodeMeta(rawMeta) : undefined

      work.push(
        (async () => {
          const highlighted = await highlightCode(
            code,
            {
              ...options,
              lang
            },
            parsedMeta?.meta,
          )

          const replacementNodes = parseHtmlFragment(highlighted.html)
          parent.children.splice(index, 1, ...replacementNodes)

          const info = new Set(highlighted.info ?? [])

          return [
            ...highlighted.warnings.map((reason) => ({
              place,
              reason,
              severity: info.has(reason) ? ('info' as const) : ('warning' as const),
            })),
            ...(parsedMeta?.reports ?? []).map((report) => ({
              code: report.code,
              place,
              reason: report.message,
              severity: report.severity ?? ('warning' as const),
            })),
          ]
        })(),
      )
    })

    // Report each distinct diagnostic once per render, in document order (the
    // first occurrence's position is kept).
    const seen = new Set<string>()

    for (const diagnostic of (await Promise.all(work)).flat()) {
      if (seen.has(diagnostic.reason)) continue
      seen.add(diagnostic.reason)

      reportDiagnostic(file, diagnostic.reason, {
        ...(diagnostic.code ? { code: diagnostic.code } : {}),
        place: diagnostic.place,
        severity: diagnostic.severity,
        source: 'code',
      })
    }
  }
}

const FAILED_RENDER_HTML = '<p>Failed to render markdown.</p>'

/**
 * Structured result of `renderMarkdown`.
 */
export type RenderedMarkdown = {
  /** Every diagnostic, in report order, with a source and (when known) a position. */
  diagnostics: RenderDiagnostic[]
  /**
   * Reference entries (`docs-table` rows and standalone `:::entry` blocks):
   * tables in the order they start in the source, each table's rows in
   * tree order. `id` is the exact row id emitted in `html`.
   */
  entries: DocEntry[]
  /** Fatal compilation errors; when non-empty, `html` is the failure placeholder. */
  errors: string[]
  /** Heading anchors in document order; `id` is the exact id emitted in `html`. */
  headings: HeadingAnchor[]
  html: string
  /** Authored URLs in document order. */
  links: MarkdownLink[]
  /** Plain text of the document without directive markup or raw HTML. */
  text: string
  /** `diagnostics` messages (kept for compatibility; includes errors). */
  warnings: string[]
}

/**
 * Headless renderer: compiles markdown to sanitized HTML and returns the
 * structured data the pipeline collects. Pure server code (no CSS, no React);
 * `MarkdownRenderer` is a thin wrapper around it.
 */
export async function renderMarkdownDocument(
  markdown: string,
  config: MarkdownRenderConfig = {},
): Promise<RenderedMarkdown> {
  const pipelineNonce = createPipelineNonce()

  try {
    const file = await unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkDirectiveLines, config)
      .use(remarkCompileLayouts)
      .use(remarkCodeFences, config)
      .use(remarkInlineDirectives)
      .use(remarkLayoutDirectives, config)
      .use(remarkValidateDirectiveThemes, config)
      .use(remarkValidatePalettes, config)
      .use(remarkCollectRenderData)
      .use(remarkHeadingAnchorsAndToc)
      .use(remarkRehype, { allowDangerousHtml: true, handlers: inlineDirectiveHandlers })
      .use(rehypeMarkPipelineElements, pipelineNonce)
      .use(rehypeRaw)
      .use(rehypeTrustBoundary, pipelineNonce)
      .use(rehypeStripAuthoredInlineStyles)
      .use(rehypeShikiCodeBlocks, resolveRenderMarkdownOptions(config))
      .use(rehypeSanitize, sanitizeSchema)
      .use(rehypeCodeFigures)
      .use(rehypeApplyLayoutClasses, config)
      .use(rehypeResolveIcons, config)
      .use(rehypeContentLayout)
      .use(rehypeStringify)
      .process(markdown)

    const data = getRenderData(file)
    const diagnostics = file.messages.map(toRenderDiagnostic)

    return {
      diagnostics,
      entries: getRenderEntries(file),
      errors: [],
      headings: data.headings ?? [],
      html: String(file),
      links: data.links ?? [],
      text: data.text ?? '',
      warnings: diagnostics.map((diagnostic) => diagnostic.message),
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to render markdown.'

    // Real compile failures were previously swallowed; log them server-side.
    // eslint-disable-next-line no-console
    console.error('[payload-markdown] Failed to render markdown:', error)

    return {
      diagnostics: [{ code: 'render-failed', message, severity: 'error', source: 'render' }],
      entries: [],
      errors: [message],
      headings: [],
      html: FAILED_RENDER_HTML,
      links: [],
      text: '',
      warnings: [message],
    }
  }
}

/**
 * Compiles markdown to sanitized HTML. Same pipeline as `renderMarkdownDocument`,
 * returning only `{ html, warnings, errors }`.
 */
export async function compileMarkdown(
  markdown: string,
  config: MarkdownRenderConfig = {},
): Promise<RenderMarkdownResult> {
  const { errors, html, warnings } = await renderMarkdownDocument(markdown, config)

  return { errors, html, warnings }
}
