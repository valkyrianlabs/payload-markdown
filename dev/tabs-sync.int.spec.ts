import { describe, expect, it } from 'vitest'

import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'

/**
 * `:::tabs{sync="…"}` (proposal 7.5): the server only marks the tabs element
 * with `data-tabs-sync`; switching and remembering are client behaviour
 * (Playwright, dev/e2e.spec.ts).
 */

const tabs = (attributes: string) =>
  [`:::tabs${attributes}`, ':::tab[Linux]{value="linux"}', 'apt', ':::', ':::tab[macOS]{value="macos"}', 'brew', ':::', ':::'].join('\n')

function codes(diagnostics: ReadonlyArray<{ code?: string; line?: number }>) {
  return diagnostics.filter((diagnostic) => diagnostic.code === 'invalid-tabs-sync').map((diagnostic) => diagnostic.line)
}

describe('tabs sync', () => {
  it('marks the tabs element with its key', async () => {
    const result = await renderMarkdownDocument(tabs('{sync="os"}'))

    expect(result.diagnostics).toEqual([])
    expect(result.html).toMatch(/<section data-vl-layout="tabs"[^>]* data-tabs-sync="os"/)
  })

  it('changes nothing else about the HTML', async () => {
    const synced = await renderMarkdownDocument(tabs('{sync="os"}'))
    const plain = await renderMarkdownDocument(tabs(''))

    expect(synced.html.replace(' data-tabs-sync="os"', '')).toBe(plain.html)
    expect(plain.html).not.toContain('data-tabs-sync')
  })

  it('keeps the key as written (trimmed), including spaces and case', async () => {
    const result = await renderMarkdownDocument(tabs('{sync=" Package Manager "}'))

    expect(result.html).toContain('data-tabs-sync="Package Manager"')
  })

  it('reports and ignores an empty or bare sync, in the renderer and the linter', async () => {
    for (const attributes of ['{sync=""}', '{sync}', '{sync="  "}']) {
      const markdown = `Intro.\n\n${tabs(attributes)}`
      const result = await renderMarkdownDocument(markdown)
      const editor = lintMarkdownDirectives(markdown)

      expect(result.html, attributes).not.toContain('data-tabs-sync')
      expect(codes(result.diagnostics), attributes).toEqual([3])
      expect(codes(editor), attributes).toEqual([3])
      expect(result.diagnostics.find((diagnostic) => diagnostic.code === 'invalid-tabs-sync')).toMatchObject({
        message: 'Tabs sync needs a non-empty key, for example sync="os"; the attribute is ignored.',
        severity: 'warning',
        source: 'directive',
      })
    }
  })

  it('is a known tabs attribute (no unknown-attribute warning)', () => {
    expect(lintMarkdownDirectives(tabs('{sync="os" default="macos"}'))).toEqual([])
  })

  it('cannot be forged from raw HTML', async () => {
    const result = await renderMarkdownDocument(
      '<section data-directive="tabs" data-tabs-sync="os"><button data-tab-trigger data-tab-value="x">x</button></section>',
    )

    expect(result.html).not.toContain('data-tabs-sync')
    expect(result.html).not.toContain('data-directive')
  })
})
