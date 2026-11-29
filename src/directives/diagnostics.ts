import type { Root, RootContent } from 'mdast'

import { visit } from 'unist-util-visit'

import type { ScannedDirectiveLine, SourceIndex } from './lineScanner.js'
import type { ResolvedDirectivePresets } from './presets.js'
import type { DirectiveLintFrame, DirectiveLintResult, LintMarkdownDirectivesOptions } from './types.js'

import { parseCodeMeta } from '../core/codeMeta.js'
import { lintUsageFence, USAGE_FENCE_LANG } from './definitions/usage.js'
import { lintInlineDirectives } from './inline/lint.js'
import { getLeafDirectiveName, getLeafDirectiveProblem } from './leafSyntax.js'
import {
  createSourceIndex,
  findNestedDirectiveMarkers,
  getNestedDirectiveMarkerDiagnostic,
  getSourceLine,
  scanDirectiveLineAt,
  splitParagraphIntoLines,
} from './lineScanner.js'
import { getIconLintDiagnostics, getPaletteLintDiagnostics } from './lint.js'
import { expandDirectivePresetLine, resolveDirectivePresets } from './presets.js'
import { layoutDirectiveRegistry } from './registry.js'
import { parseDirectiveSourceTree } from './sourceTree.js'
import { getUnknownThemeDiagnostics } from './themeDiagnostics.js'
import { liftTrappedDirectiveMarkers } from './trappedMarkers.js'

export type { LintMarkdownDirectivesOptions } from './types.js'

export type DirectiveDiagnostic = {
  /** Stable machine-readable identifier, when the renderer reports one too. */
  code?: string
  from: number
  line: number
  message: string
  /** `info` for hints (the renderer reports them as info too). */
  severity: 'info' | 'warning'
  to: number
}

type LintState = {
  currentHeadingDepth?: number
  index: SourceIndex
  /** Source lines a directive marker spans beyond its first (multi-line attribute blocks). */
  markerLines: Set<number>
  options: LintMarkdownDirectivesOptions
  presets: ResolvedDirectivePresets
  /** Reports hook results that carry their own line. */
  report: (result: DirectiveLintResult, fallback: { from: number; line: number; to: number }) => void
  source: string
  stack: DirectiveLintFrame[]
  /** A wrapper leaf's frame, closed right after the block it wraps. */
  wrapping?: DirectiveLintFrame
}

function findNearestFrameIndex(stack: DirectiveLintFrame[], predicate: (frame: DirectiveLintFrame) => boolean) {
  for (let index = stack.length - 1; index >= 0; --index) {
    const frame = stack[index]
    if (predicate(frame)) return index
  }

  return -1
}

/** A directive's own checks when its frame closes (definition `lint.close`). */
function finalizeFrame(frame: DirectiveLintFrame, options: LintMarkdownDirectivesOptions): DirectiveLintResult {
  return layoutDirectiveRegistry.get(frame.name)?.lint?.close?.(frame, { options }) ?? []
}

function popFrames(state: LintState, index: number): DirectiveLintResult {
  return state.stack.splice(index).flatMap((frame) => finalizeFrame(frame, state.options))
}

function markTopFrameContent(state: LintState) {
  const top = state.stack[state.stack.length - 1]
  if (top) top.hasContent = true
}

/** Mirrors remarkCompileLayouts: a heading shallower than a grid's parent heading closes the grid. */
function applyHeading(state: LintState, depth: number): DirectiveLintResult {
  markTopFrameContent(state)

  const top = state.stack[state.stack.length - 1]
  const diagnostics =
    top &&
    layoutDirectiveRegistry.isGridName(top.name) &&
    typeof top.parentHeadingDepth === 'number' &&
    depth < top.parentHeadingDepth
      ? popFrames(state, state.stack.length - 1)
      : []

  state.currentHeadingDepth = depth

  return diagnostics
}

function updateOpenStack(
  state: LintState,
  text: string,
  line: number,
  from: number,
): { diagnostics: DirectiveLintResult; frame?: DirectiveLintFrame } {
  const { stack } = state
  const token = layoutDirectiveRegistry.parseMarkdownLineDetailed(text).token
  const diagnostics: DirectiveLintResult = []

  if (!token) return { diagnostics }

  if (token.action === 'open') {
    markTopFrameContent(state)

    const isGrid = layoutDirectiveRegistry.isGridName(token.name)
    const frame: DirectiveLintFrame = {
      name: token.name,
      column: from - (state.index.lineStarts[line] ?? 0) + 1,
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
        options: state.options,
        ...(token.rawLabel !== undefined ? { rawLabel: token.rawLabel } : {}),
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
        diagnostics.push(...popFrames(state, gridIndex))
    }

    stack.push(frame)
    return { diagnostics, frame }
  }

  if (token.action === 'close') {
    if (stack.length === 0) return { diagnostics: ['Encountered ::: with no open layout block.'] }

    return { diagnostics: popFrames(state, stack.length - 1) }
  }

  if (token.action === 'closeGrid') {
    const index = findNearestFrameIndex(stack, (frame) =>
      layoutDirectiveRegistry.isGridName(frame.name),
    )

    if (index < 0) return { diagnostics: ['Encountered :::endcol with no open grid.'] }

    return { diagnostics: popFrames(state, index) }
  }

  const index = findNearestFrameIndex(stack, (frame) => frame.name === 'section')
  if (index < 0) return { diagnostics: ['Encountered :::end or :::endsection with no open section.'] }

  return { diagnostics: popFrames(state, index) }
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

type DiagnosticSink = (
  message: string,
  from: number,
  to: number,
  line: number,
  code?: string,
  severity?: 'info',
) => void

function lintContainerLine(state: LintState, scanned: ScannedDirectiveLine, text: string, push: DiagnosticSink) {
  const report = (message: string) => push(message, scanned.from, scanned.to, scanned.startLine)
  const at = { from: scanned.from, line: scanned.startLine, to: scanned.to }
  const result = layoutDirectiveRegistry.parseMarkdownLineDetailed(text)

  for (const message of result.diagnostics) report(message)
  for (const message of getThemeDiagnostics(text, state.options)) report(message)

  const opened = updateOpenStack(state, text, scanned.startLine, scanned.from)

  state.report(opened.diagnostics, at)

  // Tokens that do not open/close anything render as prose inside the frame.
  if (!result.token) markTopFrameContent(state)

  return opened.frame
}

/**
 * Mirrors remarkDirectiveLines for a wrapper leaf (`leaf.wraps`): directly
 * above a block of that type it opens the container form, which closes right
 * after the block; otherwise it is reported and stays text.
 */
function lintWrapperLeaf(
  state: LintState,
  scanned: ScannedDirectiveLine,
  text: string,
  wraps: { missing: { code: string; message: string }; wraps: string },
  isLast: boolean,
  push: DiagnosticSink,
  next?: RootContent,
) {
  if (!isLast || next?.type !== wraps.wraps) {
    push(wraps.missing.message, scanned.from, scanned.to, scanned.startLine, wraps.missing.code)
    return
  }

  const frame = lintContainerLine(state, scanned, layoutDirectiveRegistry.toContainerLine(text), push)
  if (frame) state.wrapping = frame
}

function lintLeafLine(
  state: LintState,
  scanned: ScannedDirectiveLine,
  text: string,
  isLast: boolean,
  push: DiagnosticSink,
  next?: RootContent,
) {
  const report = (message: string) => push(message, scanned.from, scanned.to, scanned.startLine)
  const leafName = getLeafDirectiveName(text)

  markTopFrameContent(state)

  if (!leafName) return

  const leaf = layoutDirectiveRegistry.get(leafName)?.leaf

  if (!leaf) {
    report(`Unknown directive "${leafName}".`)
    return
  }

  const problem = getLeafDirectiveProblem(text, leafName)

  if (problem) {
    report(problem)
    return
  }

  if ('wraps' in leaf) {
    lintWrapperLeaf(state, scanned, text, leaf, isLast, push, next)
    return
  }

  state.report(leaf.lint(text, state.options), { from: scanned.from, line: scanned.startLine, to: scanned.to })
}

function lintParagraph(
  state: LintState,
  paragraph: Root['children'][number],
  push: DiagnosticSink,
  next?: RootContent,
) {
  if (paragraph.type !== 'paragraph') return

  const lines = splitParagraphIntoLines(paragraph)

  for (let lineIndex = 0; lineIndex < lines.length; ++lineIndex) {
    const scanned = scanDirectiveLineAt(lines, lineIndex, state.index)

    if (!scanned) {
      markTopFrameContent(state)
      continue
    }

    const text = expandDirectivePresetLine(scanned.text, state.presets).text

    for (let line = scanned.startLine + 1; line <= scanned.endLine; ++line) state.markerLines.add(line)

    if (scanned.kind === 'container') lintContainerLine(state, scanned, text, push)
    else lintLeafLine(state, scanned, text, scanned.phrasingEnd === lines.length - 1, push, next)

    lineIndex = scanned.phrasingEnd
  }
}

/** A top-level block that is not a paragraph or heading: the innermost frame's `block` hook sees it. */
function lintBlock(state: LintState, node: RootContent) {
  const frame = state.stack[state.stack.length - 1]

  markTopFrameContent(state)

  if (frame) {
    const line = ('position' in node ? node.position?.start.line : undefined) ?? frame.line
    const from = state.index.lineStarts[line] ?? frame.from
    const result =
      layoutDirectiveRegistry.get(frame.name)?.lint?.block?.({ frame, node, options: state.options, source: state.source }) ?? []

    state.report(result, { from, line, to: from + (getSourceLine(state.index, line)?.length ?? 0) })
  }

  const wrapping = state.wrapping

  if (wrapping) {
    state.wrapping = undefined

    const index = state.stack.indexOf(wrapping)
    if (index >= 0) state.report(popFrames(state, index), { from: wrapping.from, line: wrapping.line, to: wrapping.from })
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
  const index = createSourceIndex(markdown)
  const presets = resolveDirectivePresets(options.directives, layoutDirectiveRegistry.isSupportedDirectiveName)
  const parsed = parseDirectiveSourceTree(markdown)
  // The cached parse is shared and must not be mutated: lift into a new root.
  const tree: Root = { ...parsed, children: liftTrappedDirectiveMarkers(parsed, markdown, index, presets) }

  const push: DiagnosticSink = (message, from, to, line, code, severity) =>
    diagnostics.push({ ...(code ? { code } : {}), from, line, message, severity: severity ?? 'warning', to })

  const lineEnd = (line: number) => (index.lineStarts[line] ?? 0) + (getSourceLine(index, line)?.length ?? 0)
  const state: LintState = {
    index,
    markerLines: new Set(),
    options,
    presets,
    report(result, fallback) {
      for (const entry of result) {
        if (typeof entry === 'string') {
          push(entry, fallback.from, fallback.to, fallback.line)
          continue
        }

        if (entry.line === undefined || entry.line === fallback.line && entry.column === undefined) {
          push(entry.message, fallback.from, fallback.to, fallback.line, entry.code, entry.severity)
          continue
        }

        const start = index.lineStarts[entry.line] ?? 0
        const from = start + Math.max(0, (entry.column ?? 1) - 1)

        push(entry.message, from, Math.max(from, lineEnd(entry.line)), entry.line, entry.code, entry.severity)
      }
    },
    source: markdown,
    stack: [],
  }

  const nested = findNestedDirectiveMarkers(tree, index)
  let nestedIndex = 0

  const flushNestedBefore = (line: number) => {
    while (nestedIndex < nested.length && nested[nestedIndex].line < line) {
      const marker = nested[nestedIndex++]
      push(getNestedDirectiveMarkerDiagnostic(marker), marker.from, marker.to, marker.line)
    }
  }

  tree.children.forEach((node, position) => {
    flushNestedBefore(
      ('position' in node ? node.position?.start.line : undefined) ?? Number.POSITIVE_INFINITY,
    )

    if (node.type === 'paragraph') {
      lintParagraph(state, node, push, tree.children[position + 1])
      return
    }

    if (node.type === 'heading') {
      const line = node.position?.start.line ?? 1
      const from = index.lineStarts[line] ?? 0

      state.report(applyHeading(state, node.depth), { from, line, to: from })
      return
    }

    lintBlock(state, node)
  })

  flushNestedBefore(Number.POSITIVE_INFINITY)

  for (const frame of state.stack) {
    const at = { from: frame.from, line: frame.line, to: frame.from + frame.name.length + 3 }

    state.report(finalizeFrame(frame, options), at)
    push(`Unclosed directive "${frame.name}".`, at.from, at.to, at.line)
  }

  // Inline directives (`:name[label]{…}`): the renderer's scanner, on a copy of the parse.
  for (const { code, from, line, message, severity, to } of lintInlineDirectives(markdown, tree, options, state.markerLines))
    push(message, from, to, line, code, severity === 'info' ? 'info' : undefined)
  lintCodeFences(tree, index, push)

  return diagnostics
}

/**
 * Code fences anywhere in the document, as the renderer reads them: a
 * `usage` fence is a synopsis block (remarkCodeFences); any other fence's
 * meta is parsed like the highlighter does, each distinct message reported
 * once per document at its first fence (the renderer dedupes code
 * diagnostics the same way).
 */
function lintCodeFences(tree: Root, index: SourceIndex, push: DiagnosticSink) {
  const seen = new Set<string>()

  visit(tree, 'code', (node) => {
    const line = node.position?.start.line ?? 1
    const from = index.lineStarts[line] ?? 0
    const to = from + (getSourceLine(index, line)?.length ?? 0)

    if (node.lang === USAGE_FENCE_LANG) {
      for (const report of lintUsageFence(node.value)) push(report.message, from, to, line, report.code)
      return
    }

    for (const report of parseCodeMeta(node.meta).reports) {
      if (seen.has(report.message)) continue
      seen.add(report.message)
      push(report.message, from, to, line, report.code, report.severity)
    }
  })
}
