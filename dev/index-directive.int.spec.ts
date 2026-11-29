import type { Element, Nodes } from 'hast'

import { fromHtml } from 'hast-util-from-html'
import { toString } from 'hast-util-to-string'
import { visit } from 'unist-util-visit'
import { describe, expect, it } from 'vitest'

import type { DocEntry } from '../src/core/renderData'

import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { selectIndexEntries } from '../src/directives/definitions/pageIndex'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'

/** Page-scope `:::index` (proposal 7.8): a generated index of the page's reference entries. */

const PAGE = [
  '# orbit',
  '',
  'INDEX',
  '',
  ':::docs-table[Commands]{kind="commands"}',
  '| Command | Summary | Since | Deprecated |',
  '| --- | --- | --- | --- |',
  '| `orbit sync` | Sync **now**. | 1.28 | |',
  '| `orbit pull` | Fetch without merging. | | Use `orbit sync`. |',
  '| `--force` | Overwrite local changes. | 1.28 | — |',
  ':::',
  '',
  '::docs-table[Configuration]{kind="fields" tree="."}',
  '| Key | Type | Summary |',
  '| --- | --- | --- |',
  '| `sync.interval` | `duration` | How often to sync. |',
  '',
  ':::entry[orbit push]{kind="command" since="1.28" deprecated}',
  'Send local changes.',
  ':::',
].join('\n')

function page(index: string) {
  return PAGE.replace('INDEX', index)
}

function byClass(tree: Nodes, name: string): Element[] {
  const found: Element[] = []

  visit(tree, 'element', (node) => {
    const className = node.properties.className

    if (Array.isArray(className) && className.includes(name)) found.push(node)
  })

  return found
}

async function renderIndex(index: string) {
  const result = await renderMarkdownDocument(page(index))
  const tree = fromHtml(result.html, { fragment: true })
  const nav = byClass(tree, 'vl-md-index')[0]

  return {
    ...result,
    groups: byClass(nav, 'vl-md-index-group').map((group) => ({
      caption: byClass(group, 'vl-md-index-group-title').map((node) => toString(node)).join(''),
      items: byClass(group, 'vl-md-index-item').map((item) => toString(item)),
    })),
    hrefs: byClass(nav, 'vl-md-index-link').map((link) => link.properties.href),
    items: byClass(nav, 'vl-md-index-item').map((item) => toString(item)),
    nav,
  }
}

describe('index: selection', () => {
  it('lists every entry of the page by default, in document order, without synthetic parents', async () => {
    const { diagnostics, entries, hrefs, items } = await renderIndex(':::index\n:::')

    expect(diagnostics).toEqual([])
    expect(entries.some((entry) => entry.synthetic)).toBe(true)
    expect(items).toEqual([
      'orbit sync — Sync now.',
      'orbit pull — Fetch without merging.',
      '--force — Overwrite local changes.',
      'sync.interval — How often to sync.',
      'orbit push — Send local changes.',
    ])
    // Final row ids (the same as `entries[].id`).
    expect(hrefs).toEqual(
      entries.filter((entry) => !entry.synthetic).map((entry) => `#${entry.id}`),
    )
  })

  it('filters by entry kind, a list of kinds, or a table kind standing for its rows', async () => {
    expect((await renderIndex(':::index{kind="command"}\n:::')).items.map((item) => item.split(' — ')[0])).toEqual([
      'orbit sync',
      'orbit pull',
      'orbit push',
    ])
    expect((await renderIndex(':::index{kind="option, field"}\n:::')).items.map((item) => item.split(' — ')[0])).toEqual([
      '--force',
      'sync.interval',
    ])
    expect((await renderIndex(':::index{kind="fields"}\n:::')).items.map((item) => item.split(' — ')[0])).toEqual([
      'sync.interval',
    ])
  })

  it('filters by since and deprecated (blank, "—" and false do not count as deprecated)', async () => {
    expect((await renderIndex(':::index{since="1.28"}\n:::')).items.map((item) => item.split(' — ')[0])).toEqual([
      'orbit sync',
      '--force',
      'orbit push',
    ])
    expect((await renderIndex(':::index{deprecated}\n:::')).items.map((item) => item.split(' — ')[0])).toEqual([
      'orbit pull',
      'orbit push',
    ])
    expect((await renderIndex(':::index{deprecated="false" kind="field"}\n:::')).items).toHaveLength(1)
  })

  it('keeps groups in document order with sort="name", sorting only within each group', async () => {
    const markdown = [
      ':::index{sort="name"}',
      ':::',
      '',
      '::docs-table[Zeta]{kind="options"}',
      '| Option | Summary |',
      '| --- | --- |',
      '| `--zz` | Z. |',
      '| `--bb` | B. |',
      '',
      '::docs-table[Alpha]{kind="options"}',
      '| Option | Summary |',
      '| --- | --- |',
      '| `--aa` | A. |',
    ].join('\n')
    const tree = fromHtml((await renderMarkdownDocument(markdown)).html, { fragment: true })

    expect(byClass(tree, 'vl-md-index-group').map((group) => toString(group))).toEqual(['Zeta--bb — B.--zz — Z.', 'Alpha--aa — A.'])
  })

  it('sorts by name (within each group when the matches come from several tables)', async () => {
    expect((await renderIndex(':::index{kind="command" sort="name"}\n:::')).groups).toEqual([
      { caption: 'Commands', items: ['orbit pull — Fetch without merging.', 'orbit sync — Sync now.'] },
      { caption: '', items: ['orbit push — Send local changes.'] },
    ])
    expect((await renderIndex(':::index{kind="option, field" sort="name"}\n:::')).groups.map((group) => group.items.length)).toEqual([1, 1])
    expect(
      selectIndexEntries(
        ['b', 'a10', 'a9', 'A1'].map((name) => ({ id: name, name, depth: 0, fields: {}, key: name, kind: 'option', path: [name], values: {} })),
        { deprecated: false, sort: 'name' },
      ).map((entry) => entry.name),
    ).toEqual(['A1', 'a9', 'a10', 'b'])
  })

  it('reads since and deprecated from entries[].fields / values (as the inline roles fill them)', () => {
    const entry = (name: string, fields: Record<string, string>): DocEntry => ({
      id: name,
      name,
      depth: 0,
      fields,
      key: name,
      kind: 'option',
      path: [name],
      values: fields,
    })
    const entries = [entry('--a', { since: '1.28' }), entry('--b', { deprecated: 'Use --a.' }), entry('--c', {})]

    expect(selectIndexEntries(entries, { deprecated: false, since: '1.28', sort: 'source' }).map((e) => e.name)).toEqual(['--a'])
    expect(selectIndexEntries(entries, { deprecated: true, sort: 'source' }).map((e) => e.name)).toEqual(['--b'])
  })
})

describe('index: inline roles in rows', () => {
  const ROLES = [
    ':::index[New in 2.4]{since="2.4" sort="name"}',
    ':::',
    '',
    ':::index[Deprecated]{deprecated}',
    ':::',
    '',
    '::docs-table[orbit push]{kind="options"}',
    '| Option | Summary |',
    '| --- | --- |',
    '| `--parts` | Parallel uploads. :since[2.4] |',
    '| `--format` | Output format; press :kbd[Ctrl+C] to stop. :since[2.4] |',
    '| `--legacy` | The old path; see :ref[--format]. :deprecated[3.0] |',
    '| `--quiet` | Less output. |',
  ].join('\n')

  it('filters on :since[…] and :deprecated[…] roles and shows their summaries as plain text', async () => {
    const { diagnostics, html } = await renderMarkdownDocument(ROLES)
    const indexes = [...html.matchAll(/<nav[^>]*data-directive="index"[\s\S]*?<\/nav>/g)].map((match) => toString(fromHtml(match[0], { fragment: true })))

    expect(diagnostics).toEqual([])
    expect(indexes).toEqual([
      'New in 2.4--format — Output format; press Ctrl+C to stop. 2.4--parts — Parallel uploads. 2.4',
      'Deprecated--legacy — The old path; see --format. 3.0',
    ])
    expect(html).not.toMatch(/vl-md-index-summary">[^<]*:(?:kbd|since|ref|deprecated)\[/)
  })
})

describe('index: output', () => {
  it('groups under the table captions when the matches come from several tables', async () => {
    const { groups } = await renderIndex(':::index{since="1.28"}\n:::')

    expect(groups).toEqual([
      { caption: 'Commands', items: ['orbit sync — Sync now.', '--force — Overwrite local changes.'] },
      { caption: '', items: ['orbit push — Send local changes.'] },
    ])
  })

  it('renders one flat list when the matches come from one table', async () => {
    const { groups, html } = await renderIndex(':::index{kind="option"}\n:::')

    expect(groups).toEqual([])
    expect(html).toContain(
      '<nav aria-label="Index" class="not-prose vl-md-index vl-md-index--theme-default my-6" data-directive="index" data-theme="default" data-vl-layout="index"><ul class="vl-md-index-list" role="list"><li class="vl-md-index-item" data-kind="option"><a class="vl-md-index-link" href="#commands-force"><code>--force</code></a> — <span class="vl-md-index-summary">Overwrite local changes.</span></li></ul></nav>',
    )
  })

  it('shows a title only when one is given, as a label (not a heading)', async () => {
    const { headings, html } = await renderIndex(':::index[Deprecated]{deprecated}\n:::')

    expect(html).toContain('aria-label="Deprecated"')
    expect(html).toContain('<p class="vl-md-index-title">Deprecated</p>')
    expect(headings.map((heading) => heading.text)).toEqual(['orbit'])
  })

  it('applies themes, palettes and #id', async () => {
    const { diagnostics, html } = await renderIndex(':::index{theme="panel" palette="slate" #all-commands}\n:::')

    expect(diagnostics).toEqual([])
    expect(html).toMatch(/<nav id="all-commands" aria-label="Index" class="not-prose vl-md-index vl-md-index--theme-panel my-6 rounded-xl [^"]*" data-directive="index" data-palette="slate" data-theme="panel" data-vl-layout="index" style="--pmd-/)
  })

  it('renders "No entries." and reports index-empty (info) when nothing matches', async () => {
    const { diagnostics, html } = await renderIndex(':::index{kind="env"}\n:::')

    expect(html).toContain('<p class="vl-md-index-empty">No entries.</p>')
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: 'index-empty', line: 3, severity: 'info', source: 'directive' }),
    ])
  })

  it('renders authored content after the index and reports it', async () => {
    const { diagnostics, html } = await renderIndex(':::index{kind="option"}\nAuthored note.\n:::')

    expect(html).toMatch(/<\/ul><p>Authored note\.<\/p><\/nav>/)
    expect(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.line])).toEqual([['index-has-content', 3]])
  })

  it('links to entries that come after it and to entries in other blocks', async () => {
    const { hrefs, html } = await renderIndex(':::index{kind="command"}\n:::')

    for (const href of hrefs) expect(html).toContain(`id="${String(href).slice(1)}"`)
  })
})

describe('index: diagnostics', () => {
  it('reports an unsupported sort in the renderer and the linter', async () => {
    const markdown = ':::index{sort="random"}\n:::'
    const rendered = await renderMarkdownDocument(markdown)
    const message = 'Unsupported index sort "random". Falling back to "source".'

    expect(rendered.diagnostics.map((diagnostic) => diagnostic.message)).toContain(message)
    expect(lintMarkdownDirectives(markdown).map((diagnostic) => diagnostic.message)).toContain(message)
  })

  it('reports content in the linter at the marker', () => {
    expect(lintMarkdownDirectives('# A\n\n:::index\nx\n:::').map((diagnostic) => `${diagnostic.line}:${diagnostic.code}`)).toEqual([
      '3:index-has-content',
    ])
  })

  it('leaves index-empty to the renderer (the linter does not build the page entries)', () => {
    expect(lintMarkdownDirectives(':::index{kind="env"}\n:::')).toEqual([])
  })
})

describe('index: trust boundary', () => {
  it('ignores an index marker written in raw HTML', async () => {
    const { html } = await renderMarkdownDocument('<nav data-vl-index="0" data-vl-layout="index">raw</nav>')

    expect(html).not.toContain('data-vl-index')
    expect(html).not.toContain('vl-md-index')
  })
})
