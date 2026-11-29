import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { describe, expect, it } from 'vitest'

import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'
import { extractInlineFacts } from '../src/directives/docs/vectors'
import { extractHeadingAnchors } from '../src/directives/extractHeadings'
import { splitKeys } from '../src/directives/inline/hast'
import { INLINE_DIAGNOSTIC_CODES, INLINE_ROLE_DEFINITIONS } from '../src/directives/inline/roles'
import { transformInlineDirectives } from '../src/directives/inline/scan'
import { getDirectiveSpec } from '../src/directives/spec'
import { getInlineRoleCompletionOptions } from '../src/editor/directives/completions'
import { mergeMarkdownRenderConfigs } from '../src/runtime'

const INLINE_CODES = new Set<string>(INLINE_DIAGNOSTIC_CODES)
const CHECKER = 'skills/payload-markdown/claude/scripts/check_payload_markdown_doc.py'
const python = spawnSync('python3', ['--version']).status === 0

const parser = unified().use(remarkParse).use(remarkGfm).freeze()

function records(markdown: string) {
  return transformInlineDirectives(parser.parse(markdown), markdown)
}

async function render(markdown: string, config = {}) {
  return renderMarkdownDocument(markdown, config)
}

function inlineDiagnostics(diagnostics: Array<{ code?: string; line?: number; message: string }>) {
  return diagnostics
    .filter((diagnostic) => diagnostic.code && INLINE_CODES.has(diagnostic.code))
    .map((diagnostic) => `${diagnostic.line}:${diagnostic.code}:${diagnostic.message}`)
    .sort()
}

function codesAndLines(diagnostics: Array<{ code?: null | string; line?: null | number }>) {
  return diagnostics
    .filter((diagnostic) => diagnostic.code && INLINE_CODES.has(diagnostic.code))
    .map((diagnostic) => `${diagnostic.line}:${diagnostic.code}`)
    .sort()
}

/**
 * Prose that must never be read as an inline directive (proposal section 11):
 * no record, no diagnostic, no role markup in the HTML, and the checker
 * reports nothing.
 */
const NOT_DIRECTIVES: Record<string, string> = {
  autolink: 'See <https://example.com/:kbd[x]>.',
  bareUrlPath: 'See https://example.com/:kbd[x] and www.example.com/:ref[y].',
  characterReferences: 'Write &#58;kbd[x], &colon;kbd[y] and :kbd&#91;z].',
  codeSpans: 'Write `:kbd[x]`, ``:ref[`y`]`` and `` :fact[1]{id="a:b"} ``.',
  cppScope: 'Call C::ns[x] and std::kbd[y] and a::since[1].',
  directiveLabelInList: '- ::docs-table[:kbd[]]\n',
  directiveMarkerLines: ':::callout[:kbd[]]\nBody.\n:::\n\n::button[:fact[]{id="x"}]{href="/"}',
  emojiShortcodes: 'Ship it :tada: and :kbd: and :since:.',
  escapedBracket: 'Write :kbd\\[x] and :since\\[1].',
  escapedColon: 'Write \\:kbd[x], \\\\\\:kbd[y] and \\:fact[1]{id="a:b"}.',
  fencedCode: '```md\n:kbd[x] :fact[]{id="a:b"} :kbd[\n```\n\n~~~\n:ref[nothing]\n~~~',
  footnoteReference: 'Text[^1] and x:[^kbd] and :kbd[^1].\n\n[^1]: A note.',
  htmlBlock: '<div>\n:kbd[]\n:fact[1]{id="bad"}\n</div>',
  imageAlt: 'An image ![:kbd[x]](/i.png) and ![:fact[]{id="a:b"}](/j.png).',
  indentedCode: 'Text.\n\n    :kbd[] :fact[1]{id="bad"}\n',
  keyValueIndex: 'Read key:value[0], obj:ref[0] and map:fact[k].',
  linkAfterLabel: 'A :ref[x](/url) link.',
  linkDestination: 'A [link](https://example.com/:kbd[x]) and [t](/u ":ref[y]").',
  linkReferenceDefinition: 'A [ref] link.\n\n[ref]: https://example.com ":kbd[]"',
  rawHtmlComment: 'Text <!-- :kbd[] --> more.',
  rawHtmlTag: 'Hover <span title=":kbd[x]">here</span> and <abbr title=":ref[y]">y</abbr>.',
  times: 'At 10:30[1] and 10:kbd[2].',
  unregisteredNames: 'Prose :foo[x], :KBD[y], :kbdx[z], :since-x[1] and :kbd [w].',
  urlWithPort: 'See http://localhost:8080[1] and https://example.com:fact[1].',
  windowsPaths: 'Open C:\\fact[1] or D:kbd[x] or C:\\Users\\since[1].',
  wordBefore: 'a:kbd[x] and _x_:kbd[y] and 9:since[1].',
}

describe('inline directives: what is not one', () => {
  for (const [name, markdown] of Object.entries(NOT_DIRECTIVES))
    it(`leaves ${name} as prose`, async () => {
      const rendered = await render(markdown)

      expect(records(markdown).records, name).toEqual([])
      expect(inlineDiagnostics(rendered.diagnostics), name).toEqual([])
      expect(rendered.html, name).not.toMatch(/vl-md-(?:kbd|since|deprecated|ref)/)
      expect(inlineDiagnostics(lintMarkdownDirectives(markdown)), name).toEqual([])
    })

  it.skipIf(!python)('the checker agrees that none of them is a directive', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmd-inline-'))

    for (const [name, markdown] of Object.entries(NOT_DIRECTIVES)) {
      const file = path.join(dir, `${name}.md`)
      fs.writeFileSync(file, markdown)

      const result = spawnSync('python3', [CHECKER, '--json', '--fragment', file], { encoding: 'utf8' })
      const findings = JSON.parse(result.stdout || '[]') as Array<{ code: null | string }>

      expect({ name, findings: codesAndLines(findings as never) }).toEqual({ name, findings: [] })
    }
  })
})

describe('inline directives: roles', () => {
  it('renders key caps, one <kbd> per key', async () => {
    const { diagnostics, html } = await render('Press :kbd[Ctrl+Shift+P], :kbd[Esc] or :kbd[Ctrl++].')

    expect(diagnostics).toEqual([])
    expect(html).toBe(
      '<p>Press <kbd class="vl-md-kbd"><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd></kbd>, <kbd class="vl-md-kbd"><kbd>Esc</kbd></kbd> or <kbd class="vl-md-kbd"><kbd>Ctrl</kbd>+<kbd>+</kbd></kbd>.</p>',
    )
  })

  it('splits keys at "+" and reads a "+" where a key is expected as the plus key', () => {
    expect(splitKeys('Ctrl+C')).toEqual(['Ctrl', 'C'])
    expect(splitKeys(' Ctrl + Alt + Del ')).toEqual(['Ctrl', 'Alt', 'Del'])
    expect(splitKeys('Ctrl++')).toEqual(['Ctrl', '+'])
    expect(splitKeys('Ctrl+Shift++')).toEqual(['Ctrl', 'Shift', '+'])
    expect(splitKeys('+')).toEqual(['+'])
    expect(splitKeys('Ctrl+')).toEqual(['Ctrl', '+'])
  })

  it('renders version badges that read as text', async () => {
    const { diagnostics, html, text } = await render('Added :since[1.24]; :deprecated[1.30]; :deprecated[].')

    expect(diagnostics).toEqual([])
    expect(html).toBe(
      '<p>Added <span class="vl-md-version vl-md-since" data-since="1.24">Since 1.24</span>; <span class="vl-md-version vl-md-deprecated" data-deprecated="1.30">Deprecated in 1.30</span>; <span class="vl-md-version vl-md-deprecated" data-deprecated="">Deprecated</span>.</p>',
    )
    expect(text).toBe('Added 1.24; 1.30; .')
  })

  it('renders a fact as its label alone, with no trace of the binding', async () => {
    const markdown = 'Port :fact[`36972`]{id="config:device.port" field="default"} and :fact[*on*]{id="config:tray"}.'
    const { diagnostics, html } = await render(markdown)

    expect(diagnostics).toEqual([])
    expect(html).toBe('<p>Port <code>36972</code> and <em>on</em>.</p>')
    expect(html).toBe((await render('Port `36972` and *on*.')).html)
  })

  it('validates fact bindings (syntax only)', async () => {
    const markdown = [
      ':fact[1]',
      ':fact[2]{id="relative"}',
      ':fact[3]{id="config:x" field="no spaces"}',
      ':fact[]{id="config:blank"}',
      ':fact[5]{id="config:y" field="default" extra}',
    ].join('\n\n')
    const { diagnostics } = await render(markdown)

    expect(diagnostics.map((diagnostic) => [diagnostic.line, diagnostic.code, diagnostic.severity])).toEqual([
      [1, 'invalid-binding', 'warning'],
      [3, 'invalid-binding', 'warning'],
      [5, 'invalid-binding', 'warning'],
      [7, 'blank-fact', 'info'],
      [9, 'unknown-inline-attribute', 'warning'],
    ])
    expect(extractInlineFacts(markdown).map((fact) => [fact.id, fact.field, fact.value, fact.blank])).toEqual([
      [undefined, 'value', '1', false],
      [undefined, 'value', '2', false],
      [undefined, 'value', '3', false],
      ['config:blank', 'value', '', true],
      ['config:y', 'default', '5', false],
    ])
  })

  it('reports empty labels where a role needs one and leaves the text', async () => {
    const { diagnostics, html } = await render(':kbd[] :since[] :ref[] :deprecated[]')

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['empty-inline-label', 'empty-inline-label', 'empty-inline-label'])
    expect(html).toBe(
      '<p>:kbd[] :since[] :ref[] <span class="vl-md-version vl-md-deprecated" data-deprecated="">Deprecated</span></p>',
    )
  })

  it('reports unknown attributes like block directives (with a suggestion) and still renders', async () => {
    const { diagnostics, html } = await render(':kbd[x]{size="2"} :ref[#a]{too="b"}\n\n## A')

    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      'Unknown attribute "size" on ":kbd".',
      'Unknown attribute "too" on ":ref". Did you mean "to"?',
    ])
    expect(html).toContain('<kbd class="vl-md-kbd"><kbd>x</kbd></kbd>')
    expect(html).toContain('<a class="vl-md-ref" href="#a"><code>#a</code></a>')
  })
})

describe('inline directives: labels and attributes', () => {
  it('balances nested brackets and keeps inline Markdown in the label', async () => {
    const { diagnostics, html } = await render('Use :kbd[[]] and :ref[*the* `x` flag]{to="--x"}.\n\n::docs-table\n| Flag | Summary |\n| - | - |\n| `--x` | X. |')

    expect(diagnostics).toEqual([])
    expect(html).toContain('<kbd class="vl-md-kbd"><kbd>[]</kbd></kbd>')
    expect(html).toContain('<a class="vl-md-ref" href="#x" title="X."><em>the</em> <code>x</code> flag</a>')
  })

  it('does not count escaped brackets or brackets in code spans', () => {
    const result = records('A :kbd[\\]] b :ref[`]` c]{to="#c"} :kbd[x<b title="]">y</b>]')

    expect(result.reports).toEqual([])
    expect(result.records.map((record) => [record.role, record.labelText])).toEqual([
      ['kbd', ']'],
      ['ref', '] c'],
      ['kbd', 'xy'],
    ])
  })

  it('lets a label continue over a soft line break, in a list item and a blockquote', async () => {
    const markdown = '- Press :kbd[Ctrl\n  +C] now\n\n> Then :kbd[Alt\n> +F4] too'
    const { diagnostics, html } = await render(markdown)

    expect(diagnostics).toEqual([])
    expect(html).toContain('<kbd class="vl-md-kbd"><kbd>Ctrl</kbd>+<kbd>C</kbd></kbd> now')
    expect(html).toContain('<kbd class="vl-md-kbd"><kbd>Alt</kbd>+<kbd>F4</kbd></kbd> too')
  })

  it('reports a label that closes inside other inline markup, or never closes', async () => {
    const { diagnostics, html } = await render('A :kbd[*x]* b.\n\nAn :kbd[open label.\n\n| A |\n| - |\n| :kbd[x |')

    expect(diagnostics.map((diagnostic) => `${diagnostic.line}:${diagnostic.code}`)).toEqual([
      '1:malformed-inline-directive',
      '3:malformed-inline-directive',
      '7:malformed-inline-directive',
    ])
    expect(html).toContain('An :kbd[open label.')
  })

  it('reads attributes from the source: quotes, braces in quotes, placeholders and code spans', () => {
    const result = records(':ref[mode]{to="set <vault> --mode"} :fact[1]{id="config:a}b"} :fact[2]{id=\'config:`c`\'}')

    expect(result.reports).toEqual([])
    expect(result.records.map((record) => record.attributes)).toEqual([
      { to: 'set <vault> --mode' },
      { id: 'config:a}b' },
      { id: 'config:`c`' },
    ])
  })

  it('reports a {…} block that does not close on its line', async () => {
    const { diagnostics, html } = await render(':fact[1]{id="config:a"\nfield="b"}')

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['malformed-inline-directive'])
    expect(html).toContain(':fact[1]{id="config:a"')
  })

  it('nests roles and skips what sits inside an attribute block', () => {
    const result = records(':ref[press :kbd[F1]]{to="#help"} :ref[x]{to=":kbd[]"}')

    expect(result.reports).toEqual([])
    expect(result.records.map((record) => [record.role, record.labelText])).toEqual([
      ['ref', 'press F1'],
      ['kbd', 'F1'],
      ['ref', 'x'],
    ])
  })

  it('finds roles in paragraphs split by directive lines and inside containers', async () => {
    const { diagnostics, html } = await render(':::callout\nPress :kbd[Tab].\n:::\nAfter :since[2.0]\n')

    expect(diagnostics).toEqual([])
    expect(html).toContain('Press <kbd class="vl-md-kbd"><kbd>Tab</kbd></kbd>.')
    expect(html).toContain('After <span class="vl-md-version vl-md-since" data-since="2.0">Since 2.0</span>')
  })

  it('maps escapes and character references back to the source', () => {
    const result = records('A \\* &amp; :kbd[x] &copy; :fact[\\]]{id="a:b"}')

    expect(result.reports).toEqual([])
    expect(result.records.map((record) => [record.raw, record.place])).toEqual([
      [':kbd[x]', { column: 12, line: 1 }],
      [':fact[\\]]{id="a:b"}', { column: 27, line: 1 }],
    ])
  })
})

describe('inline directives: plain text', () => {
  it('uses the label in heading text, ids, the TOC and the render text', async () => {
    const markdown = '# Copy with :kbd[Ctrl+C]\n\n:::toc\n:::\n\n## Port :fact[8080]{id="config:port"}'
    const { headings, html, text } = await render(markdown)

    expect(headings).toEqual([
      { id: 'copy-with-ctrl-c', depth: 1, text: 'Copy with Ctrl+C' },
      { id: 'port-8080', depth: 2, text: 'Port 8080' },
    ])
    expect(extractHeadingAnchors(markdown)).toEqual(headings)
    expect(html).toContain('<a href="#port-8080">Port 8080</a>')
    expect(text).toContain('Copy with Ctrl+C')
    expect(text).not.toContain(':fact')
  })

  it('makes a cell compare as the fact label, and keeps the raw cell', async () => {
    const { entries } = await render('::docs-table{kind="env"}\n| Variable | Default |\n| - | - |\n| `A` | :fact[`7`]{id="config:a"} |')

    expect(entries[0].values.default).toBe('7')
    expect(entries[0].fields.default).toBe(':fact[`7`]{id="config:a"}')
  })
})

describe('inline directives: :since and :deprecated in entries', () => {
  it('copies the version into the entry unless the entry states it', async () => {
    const markdown = [
      '::docs-table[orbit]{kind="options"}',
      '| Option | Since | Summary |',
      '| - | - | - |',
      '| `--a` | | Added :since[1.1]. |',
      '| `--b` | 1.0 | Says :since[9.9]. |',
      '| `--c` | | Old :deprecated[]. |',
      '',
      ':::entry[GET /v1/items]',
      'List items.',
      '',
      'Paging since :since[2.3]; :deprecated[3.0].',
      ':::',
    ].join('\n')
    const { entries } = await render(markdown)

    expect(entries.map((entry) => [entry.name, entry.fields.since, entry.values.since, entry.fields.deprecated, entry.values.deprecated])).toEqual([
      ['--a', '1.1', '1.1', undefined, undefined],
      ['--b', '1.0', '1.0', undefined, undefined],
      ['--c', '', '', 'true', 'true'],
      ['GET /v1/items', '2.3', '2.3', '3.0', '3.0'],
    ])
  })

  it('copies from an entry body shown in a detail row and in list layout', async () => {
    const body = ':::entry[--mode]\nMode.\n\nSince :since[1.2].\n:::\n\n:::entry[--keep]{since="1.0"}\nKeep. :since[1.5]\n:::'

    for (const layout of ['table', 'list']) {
      const { entries } = await render(`:::docs-table[prune]{kind="options" layout="${layout}"}\n\n${body}\n\n:::`)

      expect(entries.map((entry) => [entry.name, entry.fields.since]), layout).toEqual([
        ['--mode', '1.2'],
        ['--keep', '1.0'],
      ])
    }
  })

  it('cannot be attracted by raw HTML posing as an entry', async () => {
    const markdown = '<div data-entry="x" data-entry-detail="prune-mode" id="prune-mode">\n\n:since[9.9]\n\n</div>\n\n::docs-table[prune]{kind="options"}\n| Option | Summary |\n| - | - |\n| `--mode` | Mode. |'
    const { entries, html } = await render(markdown)

    expect(entries[0].fields.since).toBeUndefined()
    expect(html).not.toContain('data-entry-detail="prune-mode"')
  })
})

const TWO_TABLES = [
  'See :ref[--mode], :ref[set --mode], :ref[orbit vault set --mode] and :ref[backup --mode].',
  '',
  '::docs-table[orbit vault set]{kind="options"}',
  '| Option | Summary |',
  '| - | - |',
  '| `--mode` | Vault mode with `code` and *emphasis*. |',
  '| `--yes` | Skip the prompt; see :ref[--mode]. |',
  '',
  '::docs-table[backup]{kind="options"}',
  '| Option | Summary |',
  '| - | - |',
  '| `--mode` | Backup mode. |',
].join('\n')

describe('inline directives: :ref', () => {
  it('links to entries by a suffix of caption + path, before and inside the table', async () => {
    const { diagnostics, html } = await render(TWO_TABLES)

    expect(html).toContain(
      'See <a class="vl-md-ref" href="#orbit-vault-set-mode" title="Vault mode with code and emphasis."><code>--mode</code></a>, <a class="vl-md-ref" href="#orbit-vault-set-mode" title="Vault mode with code and emphasis."><code>set --mode</code></a>, <a class="vl-md-ref" href="#orbit-vault-set-mode"',
    )
    expect(html).toContain('<a class="vl-md-ref" href="#backup-mode" title="Backup mode."><code>backup --mode</code></a>')
    expect(html).toContain('Skip the prompt; see <a class="vl-md-ref" href="#orbit-vault-set-mode"')
    expect(diagnostics.map((diagnostic) => [diagnostic.line, diagnostic.code, diagnostic.severity])).toEqual([
      [1, 'ambiguous-ref', 'info'],
      [7, 'ambiguous-ref', 'info'],
    ])
    expect(diagnostics[0].message).toBe(
      'Reference "--mode" matches 2 entries equally well ("orbit vault set --mode", "backup --mode"); it links to the first. Name more of the path (or the table caption) to choose.',
    )
  })

  it('links standalone entries, entry bodies, keys, fact ids, #ids and headings', async () => {
    const markdown = [
      '## Listing items',
      '',
      ':::entry[GET /v1/items]{fact="api:list-items"}',
      'List items. See :ref[#listing-items] and :ref[POST /v1/items].',
      ':::',
      '',
      ':::entry[POST /v1/items]',
      'Create an item.',
      ':::',
      '',
      '::docs-table[Settings]{kind="fields"}',
      '| Key | Summary |',
      '| - | - |',
      '| transfer.max_chunk | Chunk size. |',
      '',
      ':ref[transfer.max_chunk], :ref[max_chunk], :ref[list]{to="api:list-items"}, :ref[x]{to="#post-v1-items"}.',
    ].join('\n')
    const { diagnostics, html } = await render(markdown)

    expect(diagnostics).toEqual([])
    expect(html).toContain('<a class="vl-md-ref" href="#listing-items"><code>#listing-items</code></a>')
    expect(html).toContain('<a class="vl-md-ref" href="#post-v1-items" title="Create an item."><code>POST /v1/items</code></a>')
    expect(html).toContain('<a class="vl-md-ref" href="#settings-transfer-max-chunk" title="Chunk size."><code>transfer.max_chunk</code></a>')
    expect(html).toContain('<a class="vl-md-ref" href="#settings-transfer-max-chunk" title="Chunk size."><code>max_chunk</code></a>')
    expect(html).toContain('<a class="vl-md-ref" href="#get-v1-items" title="List items. See #listing-items and POST /v1/items.">list</a>')
    expect(html).toContain('<a class="vl-md-ref" href="#post-v1-items" title="Create an item.">x</a>')
  })

  it('needs the whole own name of the entry and ignores synthetic parents', async () => {
    const markdown = ':ref[mode] :ref[transfer]\n\n::docs-table{kind="fields"}\n| Key | Summary |\n| - | - |\n| `--mode` | M. |\n| transfer.size | S. |'
    const { diagnostics } = await render(markdown)

    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      'Reference "mode" matches no entry or heading on this page; it is rendered as text.',
      'Reference "transfer" matches no entry or heading on this page; it is rendered as text.',
    ])
  })

  it('asks the host for targets the page does not have (sync or async)', async () => {
    const seen: string[] = []
    const config = {
      resolve: {
        ref: (target: string) => {
          seen.push(target)
          if (target === 'remote add') return { href: '/cli/remote#add', title: 'Add a remote' }
          if (target === 'async') return Promise.resolve({ href: '/a' })
          if (target === 'unsafe') return { href: 'javascript:alert(1)' }

          return null
        },
      },
    }
    const { diagnostics, html } = await render(':ref[remote add] :ref[async] :ref[async] :ref[unsafe] :ref[nothing]', config)

    expect(html).toBe(
      '<p><a class="vl-md-ref" href="/cli/remote#add" title="Add a remote"><code>remote add</code></a> <a class="vl-md-ref" href="/a"><code>async</code></a> <a class="vl-md-ref" href="/a"><code>async</code></a> unsafe nothing</p>',
    )
    expect(seen).toEqual(['remote add', 'async', 'unsafe', 'nothing'])
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['unresolved-ref', 'unresolved-ref'])
    expect(diagnostics[0].message).toContain('"javascript:alert(1)"')
  })

  it('reports a resolver that throws or rejects and renders the label as text', async () => {
    const seen: string[] = []
    const config = {
      resolve: {
        ref: (target: string) => {
          seen.push(target)
          if (target === 'sync') throw new Error('boom')

          return Promise.reject(new Error('offline'))
        },
      },
    }
    const { diagnostics, html } = await render(':ref[sync] :ref[sync] :ref[async]', config)

    expect(html).toBe('<p>sync sync async</p>')
    expect(seen).toEqual(['sync', 'async'])
    expect(diagnostics.map(({ code, message, severity }) => ({ code, message, severity }))).toEqual([
      { code: 'ref-resolve-failed', message: expect.stringContaining('(boom)'), severity: 'warning' },
      { code: 'ref-resolve-failed', message: expect.stringContaining('(boom)'), severity: 'warning' },
      { code: 'ref-resolve-failed', message: expect.stringContaining('(offline)'), severity: 'warning' },
    ])
  })

  it('keeps resolve through config merging', () => {
    const ref = () => null
    const page = () => null

    expect(mergeMarkdownRenderConfigs({ resolve: { ref } }, { resolve: { page } })?.resolve).toEqual({ page, ref })
    expect(mergeMarkdownRenderConfigs({ variant: 'docs' })?.resolve).toBeUndefined()
  })

  it('renders without an anchor of its own inside a link', async () => {
    const { html } = await render('[see :ref[#a]](/x)\n\n## A')

    expect(html).toContain('<p><a href="/x">see #a</a></p>')
  })

  it('cannot be forged by raw HTML', async () => {
    const { html } = await render('<span data-vl-inline="0">x</span> :kbd[y]')

    expect(html).toBe('<p><span>x</span> <kbd class="vl-md-kbd"><kbd>y</kbd></kbd></p>')
  })
})

/** Renderer and editor linter report the same inline diagnostics (code, line, message). */
const PARITY: Record<string, string> = {
  entries: ':::entry[GET /x]\nSee :ref[POST /x] and :ref[GET /x].\n:::',
  insideContainers: ':::callout\nPress :kbd[]\n:::\n\n:::docs-table\n\n| A | B |\n| - | - |\n| a | :fact[x]{id="nope"} |\n\n:::',
  malformed: 'A :kbd[*x]* b.\n\nAn :kbd[open\n\n:fact[1]{id="a:b"\nfield="c"}',
  markerContinuation: ':::callout{title="a\n:kbd[]"}\nBody\n:::',
  refs: TWO_TABLES,
  refsMissing: ':ref[nowhere] and :ref[#nowhere].\n\n## Here\n\n:ref[#here]',
  roles: 'Press :kbd[] and :kbd[x]{y} and :fact[1]{id="bad"} and :fact[]{id="a:b"}.',
}

describe('inline directives: editor linter parity', () => {
  for (const [name, markdown] of Object.entries(PARITY))
    it(`agrees on ${name}`, async () => {
      const rendered = await render(markdown)

      expect(inlineDiagnostics(lintMarkdownDirectives(markdown))).toEqual(inlineDiagnostics(rendered.diagnostics))
    })

  it('can leave unresolved references to the host', () => {
    const codes = lintMarkdownDirectives(PARITY.refsMissing, { externalRefs: true }).map((diagnostic) => diagnostic.code)

    expect(codes).not.toContain('unresolved-ref')
  })

  it('points the range at the directive', () => {
    const markdown = 'Text :fact[1]{id="bad"} here'
    const [diagnostic] = lintMarkdownDirectives(markdown)

    expect(markdown.slice(diagnostic.from, diagnostic.to)).toBe(':fact[1]{id="bad"}')
  })
})

describe.skipIf(!python)('inline directives: checker parity', () => {
  const LINE_DECIDABLE = new Set(['blank-fact', 'empty-inline-label', 'invalid-binding', 'malformed-inline-directive', 'unknown-inline-attribute'])

  for (const [name, markdown] of Object.entries({ ...PARITY, malformed: 'A :kbd[open\n\n| A |\n| - |\n| :kbd[x |' }))
    it(`agrees on ${name}`, async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmd-inline-parity-'))
      const file = path.join(dir, `${name}.md`)
      const spec = path.join(dir, 'spec.json')

      fs.writeFileSync(file, markdown)
      fs.writeFileSync(spec, JSON.stringify(getDirectiveSpec()))

      const result = spawnSync('python3', [CHECKER, '--spec', spec, '--json', '--fragment', file], { encoding: 'utf8' })
      const findings = (JSON.parse(result.stdout || '[]') as Array<{ code: null | string; line: number }>).filter(
        (finding) => finding.code && LINE_DECIDABLE.has(finding.code),
      )
      const rendered = (await render(markdown)).diagnostics.filter((diagnostic) => diagnostic.code && LINE_DECIDABLE.has(diagnostic.code))

      expect(codesAndLines(findings)).toEqual(codesAndLines(rendered))
    })
})

describe('inline directives: spec and editor', () => {
  it('publishes the roles, rules and codes under inline', () => {
    const { directives, inline } = getDirectiveSpec()

    expect(inline.form).toBe(':name[label]{attributes}')
    expect(inline.roles.map((role) => role.name)).toEqual(['kbd', 'since', 'deprecated', 'ref', 'fact'])
    expect(inline.roles.find((role) => role.name === 'fact')?.attributes).toEqual(['id', 'field'])
    expect(inline.diagnostics.codes).toEqual([...INLINE_DIAGNOSTIC_CODES])
    expect(inline.diagnostics.info).toEqual(['blank-fact', 'ambiguous-ref'])
    expect(inline.fact.defaultField).toBe('value')
    expect(new RegExp(inline.fact.field).test('max_upload.size')).toBe(true)
    expect(inline.recognition.length).toBeGreaterThan(8)
    expect(inline.ref.length).toBeGreaterThan(4)
    // Roles are not block directives.
    expect(directives.map((directive) => directive.name)).not.toContain('kbd')
  })

  it('offers the role names as completions', () => {
    expect(getInlineRoleCompletionOptions().map((option) => option.label)).toEqual(
      INLINE_ROLE_DEFINITIONS.map((role) => `:${role.name}`),
    )
  })
})
