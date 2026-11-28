import type { Root } from 'mdast'

import type { ScannedDirectiveLine, SourceIndex } from './lineScanner.js'
import type { DirectiveLintFrame, LintMarkdownDirectivesOptions } from './types.js'

import { getLeafDirectiveName, getLeafDirectiveProblem } from './leafSyntax.js'
import {
  createSourceIndex,
  findNestedDirectiveMarkers,
  getNestedDirectiveMarkerDiagnostic,
  scanDirectiveLineAt,
  splitParagraphIntoLines,
} from './lineScanner.js'
import { getIconLintDiagnostics, getPaletteLintDiagnostics } from './lint.js'
import { layoutDirectiveRegistry } from './registry.js'
import { parseDirectiveSourceTree } from './sourceTree.js'
import { getUnknownThemeDiagnostics } from './themeDiagnostics.js'

export type { LintMarkdownDirectivesOptions } from './types.js'

export type DirectiveDiagnostic = {
  from: number
  line: number
  message: string
  severity: 'warning'
  to: number
}

type LintState = {
  currentHeadingDepth?: number
  options: LintMarkdownDirectivesOptions
  stack: DirectiveLintFrame[]
}

function findNearestFrameIndex(stack: DirectiveLintFrame[], predicate: (frame: DirectiveLintFrame) => boolean) {
  for (let index = stack.length - 1; index >= 0; --index) {
    const frame = stack[index]
    if (predicate(frame)) return index
  }

  return -1
}

/** A directive's own checks when its frame closes (definition `lint.close`). */
function finalizeFrame(frame: DirectiveLintFrame): string[] {
  return layoutDirectiveRegistry.get(frame.name)?.lint?.close?.(frame) ?? []
}

function popFrames(stack: DirectiveLintFrame[], index: number): string[] {
  return stack.splice(index).flatMap((frame) => finalizeFrame(frame))
}

function markTopFrameContent(state: LintState) {
  const top = state.stack[state.stack.length - 1]
  if (top) top.hasContent = true
}

/** Mirrors remarkCompileLayouts: a heading shallower than a grid's parent heading closes the grid. */
function applyHeading(state: LintState, depth: number): string[] {
  markTopFrameContent(state)

  const top = state.stack[state.stack.length - 1]
  const diagnostics =
    top &&
    layoutDirectiveRegistry.isGridName(top.name) &&
    typeof top.parentHeadingDepth === 'number' &&
    depth < top.parentHeadingDepth
      ? popFrames(state.stack, state.stack.length - 1)
      : []

  state.currentHeadingDepth = depth

  return diagnostics
}

function updateOpenStack(
  state: LintState,
  text: string,
  line: number,
  from: number,
): string[] {
  const { stack } = state
  const token = layoutDirectiveRegistry.parseMarkdownLineDetailed(text).token
  const diagnostics: string[] = []

  if (!token) return diagnostics

  if (token.action === 'open') {
    markTopFrameContent(state)

    const isGrid = layoutDirectiveRegistry.isGridName(token.name)
    const frame: DirectiveLintFrame = {
      name: token.name,
      from,
      line,
      ...(isGrid ? { parentHeadingDepth: state.currentHeadingDepth ?? 1 } : {}),
    }

    // The directive's own nesting checks see the stack before it opens.
    diagnostics.push(
      ...(layoutDirectiveRegistry.get(token.name)?.lint?.open?.({
        attributes: token.attributes ?? {},
        frame,
        label: token.label,
        stack,
      }) ?? []),
    )

    if (isGrid) {
      // remarkCompileLayouts closes an open grid inside the nearest section.
      const gridIndex = findNearestFrameIndex(stack, (open) =>
        layoutDirectiveRegistry.isGridName(open.name),
      )
      const sectionIndex = findNearestFrameIndex(stack, (open) => open.name === 'section')

      if (gridIndex >= 0 && sectionIndex >= 0 && gridIndex > sectionIndex)
        diagnostics.push(...popFrames(stack, gridIndex))
    }

    stack.push(frame)
    return diagnostics
  }

  if (token.action === 'close') {
    if (stack.length === 0) return ['Encountered ::: with no open layout block.']

    return popFrames(stack, stack.length - 1)
  }

  if (token.action === 'closeGrid') {
    const index = findNearestFrameIndex(stack, (frame) =>
      layoutDirectiveRegistry.isGridName(frame.name),
    )

    if (index < 0) return ['Encountered :::endcol with no open grid.']

    return popFrames(stack, index)
  }

  const index = findNearestFrameIndex(stack, (frame) => frame.name === 'section')
  if (index < 0) return ['Encountered :::end or :::endsection with no open section.']

  return popFrames(stack, index)
}

function getThemeDiagnostics(text: string, options: LintMarkdownDirectivesOptions): string[] {
  const token = layoutDirectiveRegistry.parseMarkdownLineDetailed(text).token
  if (!token || token.action !== 'open') return []

  const definition = layoutDirectiveRegistry.get(token.name)

  return [
    ...getIconLintDiagnostics(token.name, token.attributes?.icon, options),
    ...getPaletteLintDiagnostics(token.name, definition?.allowedAttributes, token.attributes, options),
    ...(definition ? getUnknownThemeDiagnostics(definition, token.attributes, options.themes) : []),
  ]
}

type DiagnosticSink = (message: string, from: number, to: number, line: number) => void

function lintContainerLine(state: LintState, scanned: ScannedDirectiveLine, push: DiagnosticSink) {
  const report = (message: string) => push(message, scanned.from, scanned.to, scanned.startLine)
  const result = layoutDirectiveRegistry.parseMarkdownLineDetailed(scanned.text)

  for (const message of result.diagnostics) report(message)
  for (const message of getThemeDiagnostics(scanned.text, state.options)) report(message)
  for (const message of updateOpenStack(state, scanned.text, scanned.startLine, scanned.from))
    report(message)

  // Tokens that do not open/close anything render as prose inside the frame.
  if (!result.token) markTopFrameContent(state)
}

function lintLeafLine(state: LintState, scanned: ScannedDirectiveLine, push: DiagnosticSink) {
  const report = (message: string) => push(message, scanned.from, scanned.to, scanned.startLine)
  const leafName = getLeafDirectiveName(scanned.text)

  markTopFrameContent(state)

  if (!leafName) return

  const leaf = layoutDirectiveRegistry.get(leafName)?.leaf

  if (!leaf) {
    report(`Unknown directive "${leafName}".`)
    return
  }

  const problem = getLeafDirectiveProblem(scanned.text, leafName)

  if (problem) {
    report(problem)
    return
  }

  for (const message of leaf.lint(scanned.text, state.options)) report(message)
}

function lintParagraph(
  state: LintState,
  paragraph: Root['children'][number],
  index: SourceIndex,
  push: DiagnosticSink,
) {
  if (paragraph.type !== 'paragraph') return

  const lines = splitParagraphIntoLines(paragraph)

  for (let lineIndex = 0; lineIndex < lines.length; ++lineIndex) {
    const scanned = scanDirectiveLineAt(lines, lineIndex, index)

    if (!scanned) {
      markTopFrameContent(state)
      continue
    }

    if (scanned.kind === 'container') lintContainerLine(state, scanned, push)
    else lintLeafLine(state, scanned, push)

    lineIndex = scanned.phrasingEnd
  }
}

/**
 * Editor-side directive diagnostics. The document is parsed with the same
 * remark/GFM front end and the same directive line scanner as the renderer,
 * so code blocks, lists, blockquotes and prose are classified identically.
 * Every renderer warning about directive syntax has an editor counterpart;
 * the renderer's "Auto-closing unclosed layout block: X" is reported here as
 * "Unclosed directive "X"." at the opening marker.
 */
export function lintMarkdownDirectives(
  markdown: string,
  options: LintMarkdownDirectivesOptions = {},
): DirectiveDiagnostic[] {
  const diagnostics: DirectiveDiagnostic[] = []
  const state: LintState = { options, stack: [] }
  const index = createSourceIndex(markdown)
  const tree = parseDirectiveSourceTree(markdown)

  const push: DiagnosticSink = (message, from, to, line) =>
    diagnostics.push({ from, line, message, severity: 'warning', to })

  const nested = findNestedDirectiveMarkers(tree, index)
  let nestedIndex = 0

  const flushNestedBefore = (line: number) => {
    while (nestedIndex < nested.length && nested[nestedIndex].line < line) {
      const marker = nested[nestedIndex++]
      push(getNestedDirectiveMarkerDiagnostic(marker), marker.from, marker.to, marker.line)
    }
  }

  for (const node of tree.children) {
    flushNestedBefore(
      ('position' in node ? node.position?.start.line : undefined) ?? Number.POSITIVE_INFINITY,
    )

    if (node.type === 'paragraph') {
      lintParagraph(state, node, index, push)
      continue
    }

    if (node.type === 'heading') {
      const line = node.position?.start.line ?? 1
      const from = index.lineStarts[line] ?? 0

      for (const message of applyHeading(state, node.depth)) push(message, from, from, line)
      continue
    }

    markTopFrameContent(state)
  }

  flushNestedBefore(Number.POSITIVE_INFINITY)

  for (const frame of state.stack) {
    for (const message of finalizeFrame(frame))
      push(message, frame.from, frame.from + frame.name.length + 3, frame.line)

    push(`Unclosed directive "${frame.name}".`, frame.from, frame.from + frame.name.length + 3, frame.line)
  }

  return diagnostics
}
