import type { Paragraph, Root, RootContent } from 'mdast'
import type { Plugin } from 'unified'
import type { Position } from 'unist'

import type { PhrasingLine, ScannedDirectiveLine, SourceIndex } from '../../directives/lineScanner.js'
import type { MarkdownRenderConfig } from '../../types/core.js'
import type { DiagnosticPlace } from '../diagnostics.js'

import { getLeafDirectiveName, getLeafDirectiveProblem } from '../../directives/leafSyntax.js'
import {
  createSourceIndex,
  findNestedDirectiveMarkers,
  getNestedDirectiveMarkerDiagnostic,
  joinPhrasingLines,
  scanDirectiveLineAt,
  splitParagraphIntoLines,
} from '../../directives/lineScanner.js'
import { expandDirectivePresetLine, getDirectivePresetWarnings, resolveDirectivePresets } from '../../directives/presets.js'
import { layoutDirectiveRegistry } from '../../directives/registry.js'
import { liftTrappedDirectiveMarkers } from '../../directives/trappedMarkers.js'
import { placeAt, reportDiagnostic } from '../diagnostics.js'

type PlacedWarning = {
  code?: string
  place?: DiagnosticPlace
  reason: string
}

type WarningBuckets = {
  layout: PlacedWarning[]
  /** One bucket per leaf directive, in registry order. */
  leaf: Map<string, PlacedWarning[]>
  /** Unknown `::name` lines (historically reported with the first leaf directive). */
  unknownLeaf: PlacedWarning[]
}

function createWarningBuckets(): WarningBuckets {
  const leaf = new Map(layoutDirectiveRegistry.leafDirectiveNames.map((name) => [name, [] as PlacedWarning[]]))
  const [firstLeafName = ''] = layoutDirectiveRegistry.leafDirectiveNames

  if (!leaf.has(firstLeafName)) leaf.set(firstLeafName, [])

  return { layout: [], leaf, unknownLeaf: leaf.get(firstLeafName) ?? [] }
}

function makeSink(target: PlacedWarning[], place: DiagnosticPlace | undefined) {
  return {
    message(reason: string, options?: { code?: string }) {
      target.push({ ...(options?.code ? { code: options.code } : {}), place, reason })
    },
  }
}

function getScannedPlace(scanned: ScannedDirectiveLine, index: SourceIndex): DiagnosticPlace {
  return placeAt(scanned.startLine, index.lineStarts[scanned.startLine] ?? 0, scanned.from)
}

/** The directive's source span (from its marker to the end of its last line). */
function getScannedPosition(scanned: ScannedDirectiveLine, index: SourceIndex): Position {
  const endStart = index.lineStarts[scanned.endLine] ?? 0
  const endOffset = endStart + (index.lines[scanned.endLine]?.length ?? 0)

  return {
    end: { column: endOffset - endStart + 1, line: scanned.endLine, offset: endOffset },
    start: { ...getScannedPlace(scanned, index), offset: scanned.from },
  }
}

type SplitContext = {
  config: MarkdownRenderConfig
  index: SourceIndex
  /** The root node after the paragraph (what a wrapper leaf applies to). */
  next?: RootContent
  presets: ReturnType<typeof resolveDirectivePresets>
  warnings: WarningBuckets
}

type SplitResult = {
  nodes: RootContent[]
  /** The last line was a wrapper leaf: the next root node goes inside it, then a close token. */
  wrapsNext: boolean
}

function splitParagraph(node: Paragraph, context: SplitContext): SplitResult {
  const { config, index, presets, warnings } = context
  const lines = splitParagraphIntoLines(node)
  const out: RootContent[] = []
  let pending: PhrasingLine[] = []
  let changed = false
  let wrapsNext = false

  const flush = () => {
    if (pending.length === 0) return

    const startLine = pending[0].startLine
    const endLine = pending[pending.length - 1].endLine

    // The split paragraph has no position; keep its source lines for stages that quote it.
    out.push({
      type: 'paragraph',
      children: joinPhrasingLines(pending),
      ...(typeof startLine === 'number' && typeof endLine === 'number'
        ? { data: { vlSourceLines: { end: endLine, start: startLine } } }
        : {}),
    })
    pending = []
  }

  const emit = (replacement: RootContent, endIndex: number) => {
    flush()
    out.push(replacement)
    changed = true

    return endIndex
  }

  for (let lineIndex = 0; lineIndex < lines.length; ++lineIndex) {
    const scanned = scanDirectiveLineAt(lines, lineIndex, index)

    if (!scanned) {
      pending.push(lines[lineIndex])
      continue
    }

    const place = getScannedPlace(scanned, index)
    const push = (bucket: PlacedWarning[], reason: string, code?: string) =>
      bucket.push({ ...(code ? { code } : {}), place, reason })
    const text = expandDirectivePresetLine(scanned.text, presets).text

    if (scanned.kind === 'container') {
      const result = layoutDirectiveRegistry.parseMarkdownLineDetailed(text)

      for (const reason of result.diagnostics) push(warnings.layout, reason)

      if (result.token) {
        // The open/close marker's position, for compile-stage diagnostics.
        result.token.data = { ...result.token.data, vlPlace: place }
        lineIndex = emit(result.token, scanned.phrasingEnd)
      } else pending.push(lines[lineIndex])

      continue
    }

    const leafName = getLeafDirectiveName(text)

    if (!leafName) {
      pending.push(lines[lineIndex])
      continue
    }

    const leaf = layoutDirectiveRegistry.get(leafName)?.leaf
    const bucket = warnings.leaf.get(leafName)

    if (!leaf || !bucket) {
      push(warnings.unknownLeaf, `Unknown directive "${leafName}".`)
      pending.push(lines[lineIndex])
      continue
    }

    const problem = getLeafDirectiveProblem(text, leafName)

    if (problem) {
      push(bucket, problem)
      pending.push(lines[lineIndex])
      continue
    }

    if ('wraps' in leaf) {
      const keepAsText = () => {
        pending.push(...lines.slice(lineIndex, scanned.phrasingEnd + 1))
        lineIndex = scanned.phrasingEnd
      }

      if (scanned.phrasingEnd !== lines.length - 1 || context.next?.type !== leaf.wraps) {
        push(bucket, leaf.missing.message, leaf.missing.code)
        keepAsText()
        continue
      }

      const result = layoutDirectiveRegistry.parseMarkdownLineDetailed(layoutDirectiveRegistry.toContainerLine(text))

      for (const reason of result.diagnostics) push(bucket, reason)

      if (result.token?.action !== 'open') {
        keepAsText()
        continue
      }

      result.token.data = { ...result.token.data, vlLeafForm: true, vlPlace: place }
      lineIndex = emit(result.token, scanned.phrasingEnd)
      wrapsNext = true
      continue
    }

    const directive = leaf.build(text, makeSink(bucket, place), config, getScannedPosition(scanned, index))

    if (directive) lineIndex = emit(directive as RootContent, scanned.phrasingEnd)
    else pending.push(lines[lineIndex])
  }

  if (!changed) return { nodes: [node], wrapsNext: false }

  flush()

  return { nodes: out, wrapsNext }
}

/**
 * Lifts directive lines out of root-level paragraphs: `:::` markers become
 * layout tokens for remarkCompileLayouts, and `::name` lines become leaf
 * directive nodes built by the definition's `leaf.build`. Detection is
 * source-based (see lineScanner).
 *
 * Container markers that a table row or a lazy list/blockquote line
 * swallowed are lifted back to the top level first (trappedMarkers).
 *
 * Warnings keep the historical order: container-line diagnostics, then each
 * leaf directive's diagnostics in registry order (unknown leaf names with the
 * first leaf directive, `button`), followed by markers found inside lists,
 * blockquotes, tables or footnotes.
 */
export const remarkDirectiveLines: Plugin<[MarkdownRenderConfig?], Root> = (
  config: MarkdownRenderConfig = {},
) => {
  return (tree, file) => {
    const source = String(file.value ?? '')
    const index = createSourceIndex(source)
    const warnings = createWarningBuckets()
    const presets = resolveDirectivePresets(config.directives, layoutDirectiveRegistry.isSupportedDirectiveName)

    // Markers a table row or a lazy list/blockquote line swallowed end that block (see trappedMarkers).
    tree.children = liftTrappedDirectiveMarkers(tree, source, index, presets)

    const nestedMarkers = findNestedDirectiveMarkers(tree, index)
    const children: RootContent[] = []
    const input = tree.children

    for (let position = 0; position < input.length; ++position) {
      const node = input[position]

      if (node.type !== 'paragraph') {
        children.push(node)
        continue
      }

      const next = input[position + 1]
      const { nodes, wrapsNext } = splitParagraph(node, { config, index, next, presets, warnings })

      children.push(...nodes)

      if (wrapsNext && next) {
        children.push(next, { type: 'vlLayoutToken', action: 'close' })
        position += 1
      }
    }

    tree.children = children

    for (const reason of getDirectivePresetWarnings(config.directives, layoutDirectiveRegistry.isSupportedDirectiveName))
      reportDiagnostic(file, reason, { code: 'preset-config', source: 'config' })

    for (const { code, place, reason } of [...warnings.layout, ...[...warnings.leaf.values()].flat()])
      reportDiagnostic(file, reason, { ...(code ? { code } : {}), place, source: 'directive' })

    for (const marker of nestedMarkers)
      reportDiagnostic(file, getNestedDirectiveMarkerDiagnostic(marker), {
        code: 'nested-directive-marker',
        place: placeAt(marker.line, index.lineStarts[marker.line] ?? 0, marker.from),
        source: 'directive',
      })
  }
}
