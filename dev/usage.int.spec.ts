import type { Element } from 'hast'

import { fromHtml } from 'hast-util-from-html'
import { toString } from 'hast-util-to-string'
import { visit } from 'unist-util-visit'
import { describe, expect, it } from 'vitest'

import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'
import { parseUsageSynopsis, splitUsageFence, usagePiecesToText } from '../src/directives/usageSynopsis'

const SYNOPSIS = 'orbit remote add <name> <url> [--mode mirror|two-way|read-only] [--interval <duration>] [--yes]'

function find(html: string, predicate: (node: Element) => boolean): Element[] {
  const found: Element[] = []

  visit(fromHtml(html, { fragment: true }), 'element', (node) => {
    if (predicate(node)) found.push(node)
  })

  return found
}

const hasClass = (name: string) => (node: Element) =>
  Array.isArray(node.properties.className) && node.properties.className.includes(name)

function shape(list: Array<{ code?: string; line?: number; message: string }>) {
  return list.filter((entry) => entry.code?.startsWith('usage-')).map(({ code, line, message }) => ({ code, line, message }))
}

describe('usage synopsis grammar', () => {
  it('classifies command, positionals, options, values, groups, alternatives and repetition', () => {
    const parsed = parseUsageSynopsis('orbit pull [<remote>] [--rebase | --merge] [--depth=<n>] <path>...')

    expect(parsed).toEqual({
      balanced: true,
      pieces: [
        { kind: 'command', text: 'orbit pull' },
        { kind: 'text', text: ' ' },
        { children: [{ kind: 'arg', text: '<remote>' }], kind: 'group' },
        { kind: 'text', text: ' ' },
        {
          children: [
            { kind: 'option', text: '--rebase' },
            { kind: 'text', text: ' ' },
            { kind: 'sep', text: '|' },
            { kind: 'text', text: ' ' },
            { kind: 'option', text: '--merge' },
          ],
          kind: 'group',
        },
        { kind: 'text', text: ' ' },
        {
          children: [
            { kind: 'option', text: '--depth' },
            { kind: 'text', text: '=' },
            { kind: 'value', text: '<n>' },
          ],
          kind: 'group',
        },
        { kind: 'text', text: ' ' },
        { kind: 'arg', text: '<path>' },
        { kind: 'repeat', text: '...' },
      ],
      text: 'orbit pull [<remote>] [--rebase | --merge] [--depth=<n>] <path>...',
    })
  })

  it('reads option values: a placeholder, a word or an a|b chain after one space', () => {
    const { pieces } = parseUsageSynopsis('x [--mode mirror|two-way] [--interval <d>] -f json') as { pieces: unknown[] }
    const flat = JSON.stringify(pieces)

    expect(flat).toContain('{"kind":"value","text":"mirror|two-way"}')
    expect(flat).toContain('{"kind":"value","text":"<d>"}')
    expect(flat).toContain('{"kind":"option","text":"-f"},{"kind":"text","text":" "},{"kind":"value","text":"json"}')
  })

  it('nests groups and treats - and -- as arguments', () => {
    const parsed = parseUsageSynopsis('cat [-n [--width <w>]] - -- <file>')

    expect(parsed.balanced).toBe(true)
    expect(JSON.stringify(parsed)).toContain('{"kind":"arg","text":"-"}')
    expect(JSON.stringify(parsed)).toContain('{"kind":"arg","text":"--"}')
  })

  it('normalises whitespace and keeps the text exact', () => {
    const parsed = parseUsageSynopsis('  orbit   push\n   [--force]  ')

    expect(parsed.text).toBe('orbit push [--force]')
    if (parsed.balanced) expect(usagePiecesToText(parsed.pieces)).toBe(parsed.text)
  })

  it('reports unbalanced brackets and placeholders', () => {
    for (const source of ['a [b', 'a b]', 'a <b', 'a [<b]'])
      expect(parseUsageSynopsis(source).balanced, source).toBe(false)

    expect(parseUsageSynopsis('a <b [c]>').balanced).toBe(true)
  })

  it('reads backslash escapes as literal characters in labels only', () => {
    expect(parseUsageSynopsis('a \\[b', true)).toEqual({ balanced: true, pieces: expect.any(Array), text: 'a [b' })
    expect(parseUsageSynopsis('a \\[b').balanced).toBe(false)
  })

  it('splits a usage fence into synopses at blank lines', () => {
    expect(splitUsageFence('orbit push\n  [--force]\n\n  \norbit pull\n')).toEqual(['orbit push [--force]', 'orbit pull'])
  })
})

describe('::usage rendering', () => {
  it('renders one code per synopsis whose text is the synopsis', async () => {
    const { diagnostics, html, text } = await renderMarkdownDocument(`::usage[${SYNOPSIS}]`)
    const [block] = find(html, (node) => node.properties.dataDirective === 'usage')
    const codes = find(html, (node) => node.tagName === 'code')

    expect(diagnostics).toEqual([])
    expect(block.tagName).toBe('div')
    expect(block.properties.className).toEqual(['vl-md-usage', 'not-prose'])
    expect(codes.map((code) => toString(code))).toEqual([SYNOPSIS])
    expect(text).toBe(SYNOPSIS)
    expect(find(html, hasClass('vl-md-usage-command')).map((node) => toString(node))).toEqual(['orbit remote add'])
    expect(find(html, hasClass('vl-md-usage-arg')).map((node) => toString(node))).toEqual(['<name>', '<url>'])
    expect(find(html, hasClass('vl-md-usage-option')).map((node) => toString(node))).toEqual([
      '--mode',
      '--interval',
      '--yes',
    ])
    expect(find(html, hasClass('vl-md-usage-value')).map((node) => toString(node))).toEqual([
      'mirror|two-way|read-only',
      '<duration>',
    ])
    expect(find(html, hasClass('vl-md-usage-group'))).toHaveLength(3)
  })

  it('renders a usage fence exactly like the leaf', async () => {
    const leaf = await renderMarkdownDocument('::usage[orbit push <remote> [--force]]')
    const fence = await renderMarkdownDocument('```usage\norbit push <remote>\n  [--force]\n```')

    expect(fence.html).toBe(leaf.html)
    expect(fence.text).toBe(leaf.text)
  })

  it('renders several synopses of a fence, inside directives and lists too', async () => {
    const markdown = ':::callout\n\n```usage\norbit push\n\norbit pull\n```\n\n:::\n\n- item\n\n  ```usage\n  orbit status\n  ```'
    const { diagnostics, html, text } = await renderMarkdownDocument(markdown)

    expect(diagnostics).toEqual([])
    expect(find(html, (node) => node.tagName === 'code').map((node) => toString(node))).toEqual([
      'orbit push',
      'orbit pull',
      'orbit status',
    ])
    expect(text).toContain('orbit push\norbit pull')
  })

  it('does not read the synopsis as HTML or Markdown', async () => {
    const { html } = await renderMarkdownDocument('::usage[orbit *x* <script> `y` [--a]]')
    const [code] = find(html, (node) => node.tagName === 'code')

    expect(toString(code)).toBe('orbit *x* <script> `y` [--a]')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<em>')
  })

  it('reports usage-empty and usage-unbalanced in the renderer and the linter', async () => {
    const markdown = '::usage[]\n\n::usage[a <b]\n\n```usage\n\n```\n\n```usage\nx [y\n```\n\n::usage{x="1"}'
    const rendered = await renderMarkdownDocument(markdown)
    const editor = lintMarkdownDirectives(markdown)

    expect(shape(rendered.diagnostics)).toEqual([
      { code: 'usage-empty', line: 1, message: expect.stringContaining('no synopsis') },
      { code: 'usage-unbalanced', line: 3, message: expect.stringContaining('unbalanced') },
      { code: 'usage-empty', line: 13, message: expect.stringContaining('no synopsis') },
      { code: 'usage-empty', line: 5, message: expect.stringContaining('no synopsis') },
      { code: 'usage-unbalanced', line: 9, message: expect.stringContaining('unbalanced') },
    ])
    expect(shape(editor).sort((a, b) => (a.line ?? 0) - (b.line ?? 0))).toEqual(
      shape(rendered.diagnostics).sort((a, b) => (a.line ?? 0) - (b.line ?? 0)),
    )
    expect(rendered.warnings).toContain('Unknown attribute "x" on "usage".')
    expect(editor.map((entry) => entry.message)).toContain('Unknown attribute "x" on "usage".')
    // An unbalanced synopsis is plain code.
    const codes = find(rendered.html, (node) => node.tagName === 'code')
    expect(codes.map((node) => [toString(node), node.children.length])).toEqual([
      ['a <b', 1],
      ['x [y', 1],
    ])
  })
})

describe('::usage links options to the nearest docs-table row', () => {
  const table = (caption: string, rows: string) =>
    `::docs-table[${caption}]{kind="options"}\n| Option | Summary |\n| --- | --- |\n${rows}`

  it('links by name, alias token or aliases field, with the summary as title', async () => {
    const markdown = [
      '::usage[orbit push [--force] [-y] [--quiet] [--mode <m>] [--other]]',
      table('orbit push', '| `--force` | Push even when *behind*. |\n| `--yes, -y` | Skip the prompt. |\n| `--mode <m>` | Mode. |'),
      ':::docs-table[more]{kind="options"}\n\n:::entry[--silent]{aliases="--quiet, -q"}\nNo output.\n:::\n\n:::',
      ':::entry[--other]\nStandalone entries are not table rows.\n:::',
    ].join('\n\n')
    const { diagnostics, entries, html } = await renderMarkdownDocument(markdown)
    const links = find(html, hasClass('vl-md-usage-link'))
    const byText = Object.fromEntries(links.map((link) => [toString(link), link.properties]))

    expect(diagnostics).toEqual([])
    expect(Object.keys(byText)).toEqual(['--force', '-y', '--quiet', '--mode'])
    expect(byText['--force']).toMatchObject({ href: '#orbit-push-force', title: 'Push even when behind.' })
    expect(byText['-y']).toMatchObject({ href: `#${entries.find((entry) => entry.name === '--yes, -y')?.id}` })
    expect(byText['--quiet']).toMatchObject({ href: '#more-silent', title: 'No output.' })
    expect(byText['--mode']).toMatchObject({ href: '#orbit-push-mode-m' })
    // Unmatched options stay plain text and report nothing.
    expect(toString(find(html, hasClass('vl-md-usage-option')).at(-1)!)).toBe('--other')
  })

  it('uses the plain text of a summary with inline roles and Markdown as the title', async () => {
    const markdown = [
      '::usage[orbit watch [--format <f>]]',
      table('orbit watch', '| `--format` | Output *format*; press :kbd[Ctrl+C] to stop. :since[2.4] |'),
    ].join('\n\n')
    const { html } = await renderMarkdownDocument(markdown)
    const [link] = find(html, hasClass('vl-md-usage-link'))

    expect(link.properties.title).toBe('Output format; press Ctrl+C to stop. 2.4')
    expect(String(link.properties.title)).not.toMatch(/[:*[\]]/)
  })

  it('picks the table nearest by source line, ties going to the table that follows', async () => {
    const before = table('before', '| `--mode` | Before. |')
    const after = table('after', '| `--mode` | After. |')
    const usage = '::usage[orbit [--mode]]'

    const near = await renderMarkdownDocument([before, 'Gap.\n\nGap.\n\nGap.', usage, after].join('\n\n'))
    expect(find(near.html, hasClass('vl-md-usage-link'))[0].properties.href).toBe('#after-mode')

    const nearBefore = await renderMarkdownDocument([before, usage, 'Gap.\n\nGap.\n\nGap.', after].join('\n\n'))
    expect(find(nearBefore.html, hasClass('vl-md-usage-link'))[0].properties.href).toBe('#before-mode')

    // before ends 2 lines above (its last row), after starts 2 lines below (its marker).
    const tie = await renderMarkdownDocument([before, usage, after].join('\n\n'))
    expect(find(tie.html, hasClass('vl-md-usage-link'))[0].properties.href).toBe('#after-mode')
  })

  it('counts a usage block inside an entry body as inside its table', async () => {
    const markdown = [
      table('far', '| `--force` | Far. |'),
      'Gap.',
      ':::docs-table[orbit push]{kind="commands"}\n\n:::entry[push]\nPush.\n\n::usage[orbit push [--force]]\n\n:::entry[--force]{type="flag"}\nNear.\n:::\n\n:::\n\n:::',
    ].join('\n\n')
    const { html } = await renderMarkdownDocument(markdown)

    expect(find(html, hasClass('vl-md-usage-link'))[0].properties.title).toBe('Near.')
  })
})
