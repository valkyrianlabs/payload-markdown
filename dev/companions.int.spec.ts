import { describe, expect, it } from 'vitest'

import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'

/**
 * The reference companions together on one page: roles feed entries, entries
 * feed the index, the synopsis and :ref link to rows, and nothing reports.
 */
const PAGE = [
  '# orbit push',
  '',
  ':::index[New in 2.4]{since="2.4"}',
  ':::',
  '',
  ':::index[Deprecated]{deprecated}',
  ':::',
  '',
  '::usage[orbit push <path> [--format table|json] [--parts <n>] [--legacy]]',
  '',
  'Stop with :kbd[Ctrl+C]. See :ref[--format], or :ref[the legacy flag]{to="orbit push --legacy"}.',
  '',
  ':::docs-table[orbit push]{kind="options"}',
  '',
  '| Option | Default | Summary |',
  '| --- | --- | --- |',
  '| `--format` | :fact[`table`]{id="cli:push --format" field="default"} | Output format. :since[2.4] |',
  '| `--parts` | `4` | Parallel uploads. |',
  '| `--legacy` | | The old upload path. :deprecated[3.0] |',
  '',
  ':::entry[--parts]',
  'Each part is uploaded on its own connection; see :ref[--format] for the progress output.',
  ':::',
  '',
  ':::',
  '',
  ':::exchange[Push a file]',
  '',
  '```text title="POST /v1/push"',
  'POST /v1/push',
  '```',
  '',
  '```json title="201 Created" {2}',
  '{',
  '  "parts": 4',
  '}',
  '```',
  '',
  ':::',
  '',
  ':::tabs{sync="os"}',
  ':::tab[Linux]',
  '```bash terminal',
  '$ orbit push notes.md',
  'pushed 1 file',
  '```',
  ':::',
  ':::tab[macOS]',
  'The same.',
  ':::',
  ':::',
  '',
  ':::related',
  '- [Remotes](/guide/remotes) How replicas find each other.',
  ':::',
  '',
].join('\n')

describe('reference companions on one page', () => {
  it('renders without diagnostics, in the renderer and the linter', async () => {
    const rendered = await renderMarkdownDocument(PAGE)

    expect(rendered.errors).toEqual([])
    expect(rendered.diagnostics).toEqual([])
    expect(lintMarkdownDirectives(PAGE)).toEqual([])
  })

  it('copies :since and :deprecated into entries, and the indexes above the table list them', async () => {
    const { entries, html } = await renderMarkdownDocument(PAGE)
    const byName = Object.fromEntries(entries.map((entry) => [entry.name, entry]))

    expect(byName['--format'].fields.since).toBe('2.4')
    expect(byName['--legacy'].fields.deprecated).toBe('3.0')
    expect(byName['--parts'].fields.since).toBeUndefined()

    const indexes = [...html.matchAll(/<nav[^>]*data-directive="index"[\s\S]*?<\/nav>/g)].map((match) => match[0])

    expect(indexes).toHaveLength(2)
    expect(indexes[0]).toContain(`href="#${byName['--format'].id}"`)
    expect(indexes[0]).not.toContain(`href="#${byName['--parts'].id}"`)
    expect(indexes[1]).toContain(`href="#${byName['--legacy'].id}"`)
    expect(indexes[1]).not.toContain(`href="#${byName['--format'].id}"`)
    // Summaries are plain text: a role reads as its label, never as its source.
    expect(indexes[0]).toContain('<span class="vl-md-index-summary">Output format. 2.4</span>')
    expect(indexes[1]).toContain('<span class="vl-md-index-summary">The old upload path. 3.0</span>')
    expect(indexes.join('')).not.toContain(':since[')
  })

  it('links the synopsis options and the refs to their rows, and keeps the fact invisible', async () => {
    const { entries, html } = await renderMarkdownDocument(PAGE)
    const id = (name: string) => entries.find((entry) => entry.name === name)!.id
    const usage = html.match(/<div[^>]*data-directive="usage"[\s\S]*?<\/div>/)![0]

    for (const name of ['--format', '--parts', '--legacy']) expect(usage).toContain(`href="#${id(name)}"`)

    expect(html).toMatch(new RegExp(`<a[^>]*class="[^"]*vl-md-ref[^"]*"[^>]*href="#${id('--format')}"`))
    expect(html).toMatch(new RegExp(`<a[^>]*class="[^"]*vl-md-ref[^"]*"[^>]*href="#${id('--legacy')}"[^>]*>the legacy flag</a>`))
    expect(html).not.toContain('cli:push')
    expect(html).toContain('data-tabs-sync="os"')
    expect(html).toContain('data-terminal')
    expect(html).toContain('vl-md-exchange-status--2xx')
  })
})
