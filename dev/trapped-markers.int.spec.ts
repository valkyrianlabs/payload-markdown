import { describe, expect, it } from 'vitest'

import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { getDirectiveCloseLabels } from '../src/directives/closeLabels'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'
import { parseDirectiveSourceTree } from '../src/directives/sourceTree'

/**
 * Container markers that GFM swallows (src/directives/trappedMarkers.ts): a
 * whole-line marker at column 0 directly after a table row, or as a lazy
 * continuation line of a list item or blockquote paragraph, ends that block.
 *
 * Each case marks with ⏎ the lines where the fix applies. The contract is
 * that the document renders exactly as it would with a blank line inserted
 * there, and that the renderer, the linter and the close labels agree.
 */
const LIFTED: Record<string, string> = {
  closerAfterBlockquote: ':::callout\n> quoted\n> more\n⏎:::\n> another quote',
  closerAfterListItem: ':::callout\n- one\n- two\n⏎:::\n\nafter',
  closerAfterLooseList: ':::callout\n- one\n\n- two\n⏎:::\n\nafter',
  closerAfterNestedList: ':::callout\n> - nested\n⏎:::\nafter',
  closerAfterRow: ':::docs-table[Options]{kind="options"}\n| Option | Summary |\n| --- | --- |\n| `--yes` | Skip [the prompt][p]. |\n⏎:::\n\n[p]: /prompt',
  closerThenIndentedText: ':::callout\n- one\n⏎:::\n\n  indented after blank',
  closerThenNonInterrupting: ':::callout\n| a | b |\n| - | - |\n| 1 | 2 |\n⏎:::\n    indented\n2. two',
  crlf: ':::callout\r\n| a | b |\r\n| - | - |\r\n| 1 | 2 |\r\n⏎:::\r\nafter\r\n',
  entryAfterRow:
    ':::docs-table[Options]{kind="options"}\n| Option | Type | Summary |\n| --- | --- | --- |\n| `--mode` | `a\\|b` | Mode. |\n⏎:::entry[--mode]{type="a|b"}\nMore about [mode][p] and a note[^n].\n:::\n:::\n\n[p]: /prompt\n[^n]: A note.',
  sectionCloserAfterRow: ':::section\n## A\n| a | b |\n| - | - |\n| 1 | 2 |\n⏎:::endsection\nafter',
  several: ':::callout\n| a |\n| - |\n| 1 |\n⏎:::\n:::callout\n| b |\n| - |\n| 2 |\n⏎:::\n:::callout\n- x\n⏎:::\n',
}

/** Inputs whose markers are genuinely nested: unchanged and still reported. */
const NESTED: Record<string, string> = {
  inCell: ':::callout\n| a | b |\n| - | - |\n| ::: | x |',
  indentedInList: ':::callout\n- item\n  :::',
  inFence: '```md\n| a |\n| - |\n:::\n```',
  quotedInBlockquote: ':::callout\n> quoted\n> :::',
  textAfterMarker: '- item\n::: and more words',
  unknownName: '| a |\n| - |\n| 1 |\n:::not-a-directive',
}

describe('trapped container markers', () => {
  for (const [name, input] of Object.entries(LIFTED))
    it(`${name}: renders as if a blank line preceded the marker`, async () => {
      const markdown = input.replaceAll('⏎', '')
      const blank = input.replace(/(\r?\n)⏎/g, '$1$1')
      const fixed = await renderMarkdownDocument(markdown)
      const reference = await renderMarkdownDocument(blank)

      expect(fixed.html).toBe(reference.html)
      expect(fixed.diagnostics.map((diagnostic) => diagnostic.message)).toEqual(
        reference.diagnostics.map((diagnostic) => diagnostic.message),
      )
      expect(fixed.diagnostics.filter((diagnostic) => diagnostic.code === 'nested-directive-marker')).toEqual([])
      expect(lintMarkdownDirectives(markdown).map((diagnostic) => diagnostic.message)).toEqual(
        lintMarkdownDirectives(blank).map((diagnostic) => diagnostic.message),
      )
      expect(getDirectiveCloseLabels(markdown).map((label) => label.label)).toEqual(
        getDirectiveCloseLabels(blank).map((label) => label.label),
      )
    })

  for (const [name, markdown] of Object.entries(NESTED))
    it(`${name}: a genuinely nested marker is unchanged`, async () => {
      const rendered = await renderMarkdownDocument(markdown)
      const codes = rendered.diagnostics.map((diagnostic) => diagnostic.code)

      // The marker stays where Markdown put it, as text.
      expect(rendered.html).toContain(':::')

      if (name !== 'inFence') expect(codes).toContain('nested-directive-marker')
      else expect(codes).not.toContain('nested-directive-marker')
    })

  it('keeps diagnostics after a lifted block on their source lines', async () => {
    const markdown = ':::callout\n| a |\n| - |\n| 1 |\n:::\n\n:::callout{variant="weird"}\nx\n:::'
    const rendered = await renderMarkdownDocument(markdown)
    const editor = lintMarkdownDirectives(markdown)

    expect(rendered.diagnostics.map((diagnostic) => diagnostic.line)).toEqual([7])
    expect(editor.map((diagnostic) => diagnostic.line)).toEqual([7])
    expect(markdown.slice(editor[0].from, editor[0].to)).toBe(':::callout{variant="weird"}')
  })

  it('does not mutate the cached editor parse', () => {
    const markdown = ':::callout\n- item\n:::\n'
    const before = JSON.stringify(parseDirectiveSourceTree(markdown))

    lintMarkdownDirectives(markdown)
    getDirectiveCloseLabels(markdown)

    expect(JSON.stringify(parseDirectiveSourceTree(markdown))).toBe(before)
  })

  it('lifts preset markers too', async () => {
    const config = { directives: { presets: { flags: { attributes: { kind: 'options' }, use: 'docs-table' as const } } } }
    const markdown = '| a | b |\n| - | - |\n| 1 | 2 |\n:::flags\n:::entry[x]\nX.\n:::\n:::'
    const rendered = await renderMarkdownDocument(markdown, config)

    expect(rendered.diagnostics).toEqual([])
    expect(lintMarkdownDirectives(markdown, config)).toEqual([])
    expect(rendered.entries.map((entry) => entry.name)).toEqual(['x'])
  })
})
