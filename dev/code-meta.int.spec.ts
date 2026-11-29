import type { Element } from 'hast'

import { fromHtml } from 'hast-util-from-html'
import { toString } from 'hast-util-to-string'
import { visit } from 'unist-util-visit'
import { describe, expect, it } from 'vitest'

import { classifyTerminalLines, parseCodeMeta, parseCodeMetaRange, tokenizeCodeMeta } from '../src/core/codeMeta'
import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'

function fence(info: string, body: string, ticks = '```') {
  return `${ticks}${info}\n${body}\n${ticks}`
}

function elements(html: Element | string, predicate: (node: Element) => boolean): Element[] {
  const found: Element[] = []

  visit(typeof html === 'string' ? fromHtml(html, { fragment: true }) : html, 'element', (node) => {
    if (predicate(node)) found.push(node)
  })

  return found
}

function classes(node: Element): string[] {
  const value = node.properties.className

  return Array.isArray(value) ? value.map(String) : []
}

function lines(html: string): Element[] {
  return elements(html, (node) => classes(node).includes('line'))
}

describe('fence meta parser', () => {
  it('reads every token of the grammar', () => {
    expect(parseCodeMeta('title="orbit.yaml" {3-4} ins={6} del={2-3} wrap nolines terminal')).toEqual({
      meta: { del: [2, 3], highlight: [3, 4], ins: [6], nolines: true, terminal: true, title: 'orbit.yaml', wrap: true },
      reports: [],
    })
  })

  it('accepts single quotes, bare titles, spaces in quotes and in ranges', () => {
    expect(parseCodeMeta("title='a b.ts'").meta.title).toBe('a b.ts')
    expect(parseCodeMeta('title=config.yaml').meta.title).toBe('config.yaml')
    expect(parseCodeMeta('{1, 3-5}').meta.highlight).toEqual([1, 3, 4, 5])
    expect(tokenizeCodeMeta('title="a b" {1, 2} wrap')).toEqual(['title="a b"', '{1, 2}', 'wrap'])
  })

  it('merges repeated ranges and lets the last title win', () => {
    expect(parseCodeMeta('{1} {3} {1-2} title=a title="b"').meta).toMatchObject({ highlight: [1, 2, 3], title: 'b' })
  })

  it('rejects malformed ranges as a whole', () => {
    for (const range of ['{a-b}', '{3-1}', '{0}', '{}', '{1,}', '{1-}', '{1', '{1-20000}'])
      expect(parseCodeMetaRange(range), range).toBeUndefined()

    expect(parseCodeMeta('{a-b} ins=6 del={2-1}')).toEqual({
      meta: expect.objectContaining({ del: [], highlight: [], ins: [] }),
      reports: [
        expect.objectContaining({ code: 'invalid-code-meta', message: expect.stringContaining('"{a-b}"') }),
        expect.objectContaining({ code: 'invalid-code-meta', message: expect.stringContaining('"ins=6"') }),
        expect.objectContaining({ code: 'invalid-code-meta', message: expect.stringContaining('"del={2-1}"') }),
      ],
    })
  })

  it('ignores an unterminated quoted title and reports it as info', () => {
    expect(parseCodeMeta('title="a b {2}')).toEqual({
      meta: expect.not.objectContaining({ title: expect.anything() }),
      reports: [
        {
          code: 'invalid-code-meta',
          message: 'Unterminated quoted value in code fence meta "title="a b {2}"; it is ignored. Close the quote: title="…".',
          severity: 'info',
        },
      ],
    })
    expect(parseCodeMeta("title='x").meta.title).toBeUndefined()
    expect(parseCodeMeta('title="').reports[0]).toMatchObject({ code: 'invalid-code-meta', severity: 'info' })
  })

  it('reports unknown tokens once each, as info, by key for key=value', () => {
    expect(parseCodeMeta('copy copy filename="a.ts" filename="b.ts"').reports).toEqual([
      { code: 'unknown-code-meta', message: expect.stringContaining('"copy"'), severity: 'info' },
      { code: 'unknown-code-meta', message: expect.stringContaining('"filename"'), severity: 'info' },
    ])
  })

  it('classifies terminal lines', () => {
    expect(classifyTerminalLines(['$ a \\', '  --b \\', '  --c', 'out', '$', '$ d', ' $ e'])).toEqual([
      'command',
      'continuation',
      'continuation',
      'output',
      'output',
      'command',
      'output',
    ])
  })
})

describe('fence meta rendering', () => {
  it('leaves blocks without meta byte-identical to an empty meta', async () => {
    const plain = await renderMarkdownDocument(fence('ts', 'const a = 1'))
    const spaced = await renderMarkdownDocument(fence('ts ', 'const a = 1'))

    expect(spaced.html).toBe(plain.html)
    expect(plain.html.startsWith('<pre class="md-code-enhanced shiki github-dark">')).toBe(true)
  })

  it('wraps a titled block in a figure with a text caption', async () => {
    const { diagnostics, html } = await renderMarkdownDocument(fence('yaml title="<b>orbit</b>.yaml"', 'a: 1'))

    expect(diagnostics).toEqual([])
    expect(html).toMatch(
      /^<figure class="md-code-figure" data-code-figure=""><figcaption class="md-code-title not-prose">&#x3C;b>orbit&#x3C;\/b>.yaml<\/figcaption><pre class="md-code-enhanced shiki github-dark">/,
    )
    expect(html).not.toContain('data-code-title')
    expect(html.endsWith('</pre></figure>')).toBe(true)
  })

  it('marks highlighted, inserted and removed lines; lines past the end are ignored', async () => {
    const { diagnostics, html } = await renderMarkdownDocument(fence('ts {1,9} ins={2} del={3}', 'a\nb\nc'))
    const [first, second, third] = lines(html)

    expect(diagnostics).toEqual([])
    expect(classes(first)).toContain('md-line-highlight')
    expect(classes(second)).toContain('md-line-ins')
    expect(classes(third)).toContain('md-line-del')
    expect(lines(html)).toHaveLength(3)
  })

  it('turns line numbers off with nolines and adds the wrap class', async () => {
    const { html } = await renderMarkdownDocument(fence('ts nolines wrap', 'a'))

    expect(html).toContain('class="md-code-enhanced md-code-wrap shiki github-dark"')
    expect(html).toContain('md-line-no-numbers')
    expect(html).not.toContain('md-line-number')
  })

  it('keeps title, marks and terminal structure with enhanced code blocks off', async () => {
    const { html } = await renderMarkdownDocument(fence('bash title=t {1} terminal', '$ ls\nout'), {
      code: { enhanced: false },
    })

    expect(html).toContain('<figcaption class="md-code-title not-prose">t</figcaption>')
    expect(html).toContain('data-terminal=""')
    expect(html).toContain('md-line-highlight')
    expect(html).toContain('md-terminal-prompt')
    expect(html).not.toContain('md-code-enhanced')
  })

  it('separates terminal commands, continuations and plain-text output', async () => {
    const markdown = fence('bash terminal', "$ orbit push \\\n  --force\nPushed 3 objects (it's done).\n$ orbit status")
    const { html } = await renderMarkdownDocument(markdown)
    const [command, continuation, output, second] = lines(html)
    const [pre] = elements(html, (node) => node.tagName === 'pre')

    expect(pre.properties.dataTerminal).toBe('')
    expect(classes(command)).toContain('md-terminal-command')
    expect(classes(continuation)).toContain('md-terminal-continuation')
    expect(classes(output)).toContain('md-terminal-output')
    expect(classes(second)).toContain('md-terminal-command')

    const prompts = elements(html, (node) => classes(node).includes('md-terminal-prompt'))
    expect(prompts.map((node) => toString(node))).toEqual(['$ ', '$ '])

    // Output is one plain span, never shell tokens (the apostrophe opens no string).
    const outputSpans = elements(output, (node) => node !== output && node.tagName === 'span' && !classes(node).includes('md-line-number'))
    expect(outputSpans.map((node) => classes(node))).toEqual([['md-terminal-output-text']])
    expect(toString(output).replace(/^\d+/, '')).toBe("Pushed 3 objects (it's done).")
    // The command after the output is still highlighted as shell.
    expect(elements(second, (node) => /color:/.test(String(node.properties.style ?? ''))).length).toBeGreaterThan(1)
  })

  it('reports meta diagnostics once per message, at the first fence, in both the renderer and the linter', async () => {
    const markdown = [fence('ts bogus {x}', 'a'), fence('ts bogus', 'b'), fence('text {1-0}', 'c')].join('\n\n')
    const rendered = await renderMarkdownDocument(markdown)
    const editor = lintMarkdownDirectives(markdown)
    const shape = (list: Array<{ code?: string; line?: number; message: string; severity: string }>) =>
      list.map(({ code, line, message, severity }) => ({ code, line, message, severity }))

    expect(shape(rendered.diagnostics)).toEqual([
      { code: 'unknown-code-meta', line: 1, message: expect.stringContaining('"bogus"'), severity: 'info' },
      { code: 'invalid-code-meta', line: 1, message: expect.stringContaining('"{x}"'), severity: 'info' },
      { code: 'invalid-code-meta', line: 9, message: expect.stringContaining('"{1-0}"'), severity: 'info' },
    ])
    expect(shape(editor)).toEqual(shape(rendered.diagnostics))
  })

  it('keeps fence meta problems informational, so content from before meta was read stays clean', async () => {
    const { diagnostics, html } = await renderMarkdownDocument(fence('jsx {props}', '<A {...props} />'))

    expect(diagnostics.map(({ code, severity }) => ({ code, severity }))).toEqual([{ code: 'invalid-code-meta', severity: 'info' }])
    expect(lintMarkdownDirectives(fence('jsx {props}', 'x')).map(({ severity }) => severity)).toEqual(['info'])
    expect(html).not.toContain('md-line-highlight')
  })

  it('reads CRLF sources line by line: terminal output, continuations and line marks', async () => {
    const crlf = (text: string) => text.replace(/\n/g, '\r\n')
    const terminal = await renderMarkdownDocument(crlf(fence('bash terminal', '$ orbit push \\\n  --force\nPushed.\nDone.\n$ orbit status')))
    const terminalLines = lines(terminal.html)

    expect(terminalLines.map((line) => classes(line).find((name) => name.startsWith('md-terminal-')))).toEqual([
      'md-terminal-command',
      'md-terminal-continuation',
      'md-terminal-output',
      'md-terminal-output',
      'md-terminal-command',
    ])
    expect(terminal.html).not.toContain('\r')
    expect(terminal.html).not.toContain('md-empty-line')
    expect(toString(terminalLines[2]).replace(/^\d+/, '')).toBe('Pushed.')

    const marked = await renderMarkdownDocument(crlf(fence('ts {2} ins={3}', 'a\nb\nc')))
    const [first, second, third] = lines(marked.html)

    expect(classes(first)).not.toContain('md-line-highlight')
    expect(classes(second)).toContain('md-line-highlight')
    expect(classes(third)).toContain('md-line-ins')
  })

  it('reads meta of fences inside directives and lists', async () => {
    const markdown = ':::callout\n\n```ts title=a.ts\nx\n```\n\n:::\n\n- item\n\n  ```ts {1}\n  y\n  ```'
    const { html } = await renderMarkdownDocument(markdown)

    expect(html).toContain('<figcaption class="md-code-title not-prose">a.ts</figcaption>')
    expect(html).toContain('md-line-highlight')
  })
})

describe('fence meta is pipeline-only', () => {
  it('ignores a meta property authored in raw HTML', async () => {
    const markdown =
      '<pre><code class="language-ts" data-pmd-code-meta="title=&quot;&lt;img src=x onerror=alert(1)&gt;&quot; terminal">x</code></pre>'
    const { html } = await renderMarkdownDocument(markdown)

    expect(html).not.toContain('figure')
    expect(html).not.toContain('data-terminal')
    expect(html).not.toContain('onerror')
  })

  it('strips data-code-title, data-terminal and data-code-figure authored in raw HTML', async () => {
    const markdown =
      '<figure data-code-figure><pre data-code-title="x" data-terminal><code>y</code></pre></figure>\n\n<pre data-code-title="z">w</pre>'
    const { html } = await renderMarkdownDocument(markdown)

    expect(html).not.toContain('data-code-title')
    expect(html).not.toContain('data-terminal')
    expect(html).not.toContain('data-code-figure')
    expect(html).not.toContain('<figcaption')
  })
})
