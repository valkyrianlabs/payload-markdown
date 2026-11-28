import type { Paragraph, Root, RootContent } from 'mdast'
import type { Plugin } from 'unified'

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
import { layoutDirectiveRegistry } from '../../directives/registry.js'
import { placeAt, reportDiagnostic } from '../diagnostics.js'

type PlacedWarning = {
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
    message(reason: string) {
      target.push({ place, reason })
    },
  }
}

function getScannedPlace(scanned: ScannedDirectiveLine, index: SourceIndex): DiagnosticPlace {
  return placeAt(scanned.startLine, index.lineStarts[scanned.startLine] ?? 0, scanned.from)
}

function splitParagraph(
  node: Paragraph,
  index: SourceIndex,
  warnings: WarningBuckets,
  config: MarkdownRenderConfig,
): RootContent[] {
  const lines = splitParagraphIntoLines(node)
  const out: RootContent[] = []
  let pending: PhrasingLine[] = []
  let changed = false

  const flush = () => {
    if (pending.length > 0) out.push({ type: 'paragraph', children: joinPhrasingLines(pending) })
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
    const push = (bucket: PlacedWarning[], reason: string) => bucket.push({ place, reason })

    if (scanned.kind === 'container') {
      const result = layoutDirectiveRegistry.parseMarkdownLineDetailed(scanned.text)

      for (const reason of result.diagnostics) push(warnings.layout, reason)

      if (result.token) {
        // The open/close marker's position, for compile-stage diagnostics.
        result.token.data = { ...result.token.data, vlPlace: place }
        lineIndex = emit(result.token, scanned.phrasingEnd)
      } else pending.push(lines[lineIndex])

      continue
    }

    const leafName = getLeafDirectiveName(scanned.text)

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

    const problem = getLeafDirectiveProblem(scanned.text, leafName)

    if (problem) {
      push(bucket, problem)
      pending.push(lines[lineIndex])
      continue
    }

    const directive = leaf.build(scanned.text, makeSink(bucket, place), config)

    if (directive) lineIndex = emit(directive as RootContent, scanned.phrasingEnd)
    else pending.push(lines[lineIndex])
  }

  if (!changed) return [node]

  flush()

  return out
}

/**
 * Lifts directive lines out of root-level paragraphs: `:::` markers become
 * layout tokens for remarkCompileLayouts, and `::name` lines become leaf
 * directive nodes built by the definition's `leaf.build`. Detection is
 * source-based (see lineScanner).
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
    const index = createSourceIndex(String(file.value ?? ''))
    const warnings = createWarningBuckets()
    const nestedMarkers = findNestedDirectiveMarkers(tree, index)

    tree.children = tree.children.flatMap((node): RootContent[] =>
      node.type === 'paragraph' ? splitParagraph(node, index, warnings, config) : [node],
    )

    for (const { place, reason } of [...warnings.layout, ...[...warnings.leaf.values()].flat()])
      reportDiagnostic(file, reason, { place, source: 'directive' })

    for (const marker of nestedMarkers)
      reportDiagnostic(file, getNestedDirectiveMarkerDiagnostic(marker), {
        code: 'nested-directive-marker',
        place: placeAt(marker.line, index.lineStarts[marker.line] ?? 0, marker.from),
        source: 'directive',
      })
  }
}
