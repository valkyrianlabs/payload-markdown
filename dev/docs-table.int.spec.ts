import type { Element, Root } from 'hast'

import { fromHtml } from 'hast-util-from-html'
import { toString } from 'hast-util-to-string'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { visit } from 'unist-util-visit'
import { describe, expect, it } from 'vitest'

import type { MarkdownRenderConfig } from '../src/types/core'

import { createIdRegistry } from '../src/core/plugins/rehypeApplyLayoutClasses'
import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { getDirectiveCloseLabels } from '../src/directives/closeLabels'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'
import { BUILT_IN_DOCS_KINDS, findDocsKindForEntry, getResolvedDocsKindCacheSize, resolveDocsKind } from '../src/directives/docs/kinds'
import { DOCS_MAX_DEPTH } from '../src/directives/docs/model'
import { DOCS_TABLE_VECTOR_INPUTS } from '../src/directives/docs/vectorInputs'
import { buildDocsTableVectors, DOCS_TABLE_VECTORS_FORMAT, extractDocsTableModels } from '../src/directives/docs/vectors'
import { getDirectiveSpec } from '../src/directives/spec'
import { createEditorDirectiveConfig, readEditorDirectiveConfig } from '../src/editor/directiveConfig'
import {
  getDirectiveAttributeCompletionOptions,
  getDirectiveCompletionOptions,
  getDirectiveThemeValueCompletionOptions,
} from '../src/editor/directives/completions'
import { renderMarkdown } from '../src/render/renderMarkdown'
import { mergeMarkdownRenderConfigs } from '../src/runtime/index'

/**
 * Reference tables: `:::docs-table` / `::docs-table` and `:::entry`
 * (Appendix A of the reference-docs proposal). The golden corpus pins the
 * exact output of dev/golden/reference-*.md; these tests state the rules.
 */

async function render(markdown: string, config: MarkdownRenderConfig = {}) {
  const result = await renderMarkdownDocument(markdown, config)

  return { ...result, tree: fromHtml(result.html, { fragment: true }) }
}

function findAll(tree: Element | Root, test: (node: Element) => boolean): Element[] {
  const found: Element[] = []

  visit(tree, 'element', (node) => {
    if (test(node)) found.push(node)
  })

  return found
}

const prop = (node: Element | undefined, name: string) => node?.properties?.[name]
const rows = (tree: Root) => findAll(tree, (node) => node.tagName === 'tr' && prop(node, 'dataEntry') !== undefined)
const codes = (diagnostics: Array<{ code?: string }>) => diagnostics.map((diagnostic) => diagnostic.code).filter(Boolean)

const OPTIONS_TABLE = [
  '::docs-table[orbit remote retention set]{kind="options" from="cli:remote retention set"}',
  '| Option | Type | Range | Summary |',
  '| --- | --- | --- | --- |',
  '| `--mode` | `off\\|daily-snapshots\\|remote-history` | | Retention mode. |',
  '| `--keep-count` | `n` | `1..20` | |',
].join('\n')

describe('docs-table: forms', () => {
  it('reads ::docs-table directly above a pipe table as the container form around it', async () => {
    const result = await render(OPTIONS_TABLE)
    const [wrapper] = findAll(result.tree, (node) => prop(node, 'dataDirective') === 'docs-table')

    expect(result.diagnostics).toEqual([])
    expect(prop(wrapper, 'dataKind')).toBe('options')
    expect(prop(wrapper, 'dataLayout')).toBe('table')
    expect(rows(result.tree).map((row) => prop(row, 'id'))).toEqual([
      'orbit-remote-retention-set-mode',
      'orbit-remote-retention-set-keep-count',
    ])
    // One table only: the authored table became the docs-table, not a second plain one.
    expect(findAll(result.tree, (node) => node.tagName === 'table')).toHaveLength(1)
  })

  it('accepts a blank line between the leaf and its table, and a multi-line attribute block', async () => {
    for (const markdown of [
      '::docs-table{kind="env"}\n\n| Variable | Meaning |\n| --- | --- |\n| `A` | a |',
      '::docs-table{\n  kind="env"\n}\n| Variable | Meaning |\n| --- | --- |\n| `A` | a |',
    ]) {
      const result = await render(markdown)

      expect(result.diagnostics, markdown).toEqual([])
      expect(rows(result.tree).map((row) => prop(row, 'dataEntry'))).toEqual(['A'])
    }
  })

  it('reports docs-table-no-table and keeps the line as text when no table follows', async () => {
    for (const markdown of ['::docs-table{kind="options"}\n\nJust prose.', '::docs-table\nmore text\n\n| A | B |\n| - | - |\n| a | b |']) {
      const result = await render(markdown)

      expect(codes(result.diagnostics)).toEqual(['docs-table-no-table'])
      expect(result.diagnostics[0].line).toBe(1)
      expect(result.html).toContain('<p>::docs-table')
      expect(result.html).not.toContain('data-directive="docs-table"')
    }
  })

  it('renders other Markdown in a container above or below the table', async () => {
    const result = await render(
      ':::docs-table[Codes]\n\nBefore.\n\n| Code | Meaning |\n| --- | --- |\n| `1` | One. |\n\nAfter.\n\n:::',
    )
    const [wrapper] = findAll(result.tree, (node) => prop(node, 'dataDirective') === 'docs-table')
    const children = wrapper.children.filter((child): child is Element => child.type === 'element')

    expect(children.map((child) => child.tagName)).toEqual(['p', 'div', 'p'])
    expect(toString(children[0])).toBe('Before.')
    expect(toString(children[2])).toBe('After.')
  })

  it('never reads markers inside code fences or list items as directives', async () => {
    const fenced = await render('```text\n::docs-table{kind="options"}\n| A | B |\n| - | - |\n| a | b |\n```')
    const listed = await render('- ::docs-table{kind="options"}\n- :::entry[x]\n\n| A | B |\n| - | - |\n| a | b |')

    expect(fenced.html).not.toContain('data-directive')
    expect(fenced.entries).toEqual([])
    expect(listed.html).not.toContain('data-directive')
    expect(codes(listed.diagnostics)).toEqual(['nested-directive-marker', 'nested-directive-marker'])
  })
})

describe('docs-table: rows, joins and trees', () => {
  it('joins an :::entry to the row with the same name: fields add, the body becomes the detail', async () => {
    const result = await render(
      [
        ':::docs-table[orbit fs]{kind="exit-codes"}',
        '',
        '| Code | Meaning | Since |',
        '| --- | --- | --- |',
        '| `65` | A damaged transfer. | 1.0 |',
        '| `69` | The remote is read-only here. | |',
        '',
        ':::entry[69]{since="1.2" scope="put"}',
        'Applies to `put`, `rm` and `mv`.',
        ':::',
        '',
        ':::entry[`65`]{since="1.1"}',
        'Retry.',
        ':::',
        '',
        ':::entry[77]',
        'Permission denied.',
        ':::',
        '',
        ':::',
      ].join('\n'),
    )
    const [first, second, third] = result.entries

    expect(result.entries.map((entry) => entry.name)).toEqual(['65', '69', '77'])
    // The blank Since cell is filled by the entry; the conflicting one keeps the cell.
    expect(second.fields).toEqual({ scope: 'put', since: '1.2' })
    expect(second.summary).toBe('The remote is read-only here.')
    expect(first.fields).toEqual({ since: '1.0' })
    expect(third.summary).toBe('Permission denied.')
    expect(result.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.line, diagnostic.severity])).toEqual([
      ['entry-field-conflict', 12, 'warning'],
      // 77 matches no row: still a row, with an info hint for typos.
      ['entry-unmatched', 16, 'info'],
    ])

    const detail = findAll(result.tree, (node) => prop(node, 'dataEntryDetail') === 'orbit-fs-69')

    expect(toString(detail[0])).toContain('Applies to put, rm and mv.')
    expect(toString(detail[0])).toContain('Scope')
  })

  it('takes an entry-only row summary from its first paragraph and keeps the rest as the detail', async () => {
    const result = await render(':::docs-table\n\n:::entry[a]\nShort.\n\nLonger detail.\n:::\n\n:::')

    expect(result.entries[0].summary).toBe('Short.')
    expect(toString(findAll(result.tree, (node) => prop(node, 'dataField') === 'summary' && node.tagName === 'td')[0])).toBe('Short.')
    expect(toString(findAll(result.tree, (node) => prop(node, 'dataEntryDetail') !== undefined)[0])).toBe('Longer detail.')
  })

  it('builds a tree from tree="." and synthesises missing parents; nested entries add levels', async () => {
    const result = await render(
      [
        ':::docs-table[Settings]{kind="fields"}',
        '',
        '| Key | Default | Meaning |',
        '| --- | --- | --- |',
        '| `transfer.media.remote` | `nearest` | Remote reads. |',
        '| `transfer.max` | `64` | Largest. |',
        '',
        ':::entry[transfer.media]',
        'Media.',
        '',
        ':::entry[lanes]{default="2"}',
        'Lanes.',
        ':::',
        '',
        ':::',
        '',
        ':::',
      ].join('\n'),
    )

    expect(result.entries.map((entry) => [entry.path.join('.'), entry.depth, entry.synthetic ?? false])).toEqual([
      ['transfer', 0, true],
      ['transfer.media', 1, false],
      ['transfer.media.remote', 2, false],
      ['transfer.media.lanes', 2, false],
      ['transfer.max', 1, false],
    ])
    expect(result.entries[2].parent).toBe('settings-transfer-media')
    expect(rows(result.tree).map((row) => [prop(row, 'dataDepth'), prop(row, 'dataParent')])).toEqual([
      ['0', undefined],
      ['1', 'settings-transfer'],
      ['2', 'settings-transfer-media'],
      ['2', 'settings-transfer-media'],
      ['1', 'settings-transfer'],
    ])
  })

  it('keeps a leading separator on the first segment (tree="/")', async () => {
    const result = await render('::docs-table{kind="paths"}\n| Path | Purpose |\n| --- | --- |\n| `/var/lib/x` | State. |')

    expect(result.entries.map((entry) => entry.name)).toEqual(['/var', '/var/lib', '/var/lib/x'])
    expect(result.entries[2].key).toBe('/var/lib/x')
  })

  it('reports duplicate names and renders both rows', async () => {
    const result = await render(':::docs-table\n\n| A | B |\n| - | - |\n| a | 1 |\n| a | 2 |\n\n:::')

    expect(result.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.line])).toEqual([['duplicate-entry', 6]])
    expect(rows(result.tree).map((row) => prop(row, 'id'))).toEqual(['a', 'a-1'])
  })

  it('uses only the first table for rows and renders the others as plain tables', async () => {
    const result = await render(':::docs-table\n\n| A | B |\n| - | - |\n| a | b |\n\n| C | D |\n| - | - |\n| c | d |\n\n:::')

    expect(codes(result.diagnostics)).toEqual(['docs-table-multiple-tables'])
    expect(result.entries.map((entry) => entry.name)).toEqual(['a'])
    expect(result.html).toContain('<div class="pmd-table overflow-x-auto"><table>')
  })
})

describe('docs-table: ids', () => {
  it('derives ids from the caption (or #id) and the path, never from position or fact', async () => {
    const a = await render('::docs-table[My Table]\n| Name | fact |\n| - | - |\n| `x` | `s:x` |\n| `y` | |')
    const b = await render('::docs-table[My Table]\n| Name | fact |\n| - | - |\n| `y` | `s:other` |\n| `x` | |')

    expect(a.entries.map((entry) => [entry.name, entry.id])).toEqual([
      ['x', 'my-table-x'],
      ['y', 'my-table-y'],
    ])
    expect(b.entries.map((entry) => [entry.name, entry.id])).toEqual([
      ['y', 'my-table-y'],
      ['x', 'my-table-x'],
    ])
  })

  it('accepts #id on the table (prefix and wrapper id) and on entries (override), keeping them safe', async () => {
    const result = await render(
      ':::docs-table[Long]{#cli}\n\n:::entry[--a]{#alpha}\nA.\n:::\n\n:::entry[--b]{id="b\\" onclick=\\"x"}\nB.\n:::\n\n:::entry[--c]\nC.\n:::\n\n:::',
    )

    expect(result.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.line])).toEqual([['invalid-id', 7]])
    expect(findAll(result.tree, (node) => prop(node, 'dataDirective') === 'docs-table')[0].properties.id).toBe('cli')
    expect(result.entries.map((entry) => entry.id)).toEqual(['alpha', 'b-onclick-x', 'cli-c'])
    expect(result.html).not.toContain('onclick=')
  })

  it('makes ids unique against headings and other tables', async () => {
    const result = await render('## Flags a\n\n::docs-table[Flags]\n| Name | B |\n| - | - |\n| `a` | b |\n\n::docs-table[Flags]\n| Name | B |\n| - | - |\n| `a` | b |')

    expect(result.headings[0].id).toBe('flags-a')
    expect(result.entries.map((entry) => entry.id)).toEqual(['flags-a-1', 'flags-a-2'])
  })
})

describe('docs-table: layouts', () => {
  const TREE = [
    ':::docs-table[Cmds]{kind="commands" expand="1"}',
    '',
    ':::entry[remote]',
    'Remotes.',
    '',
    ':::entry[create]{args="<name>"}',
    'Create.',
    '',
    ':::entry[--quota]{type="size" open}',
    'Quota.',
    '',
    'Accepts `10G`.',
    ':::',
    '',
    ':::',
    '',
    ':::',
    '',
    ':::',
  ].join('\n')

  it('table: a real table with caption, column headers, row headers and detail rows', async () => {
    const result = await render(
      ':::docs-table[Options]{kind="options"}\n\n| Option | Type | Summary |\n| --- | --- | --- |\n| `--a` | `n` | A. |\n\n:::entry[--a]\nA.\n\nMore about a.\n:::\n\n:::',
    )
    const [table] = findAll(result.tree, (node) => node.tagName === 'table')

    expect(toString(findAll(table, (node) => node.tagName === 'caption')[0])).toBe('Options')
    expect(findAll(table, (node) => node.tagName === 'th' && prop(node, 'scope') === 'col').map((node) => toString(node))).toEqual([
      'Option',
      'Type',
      'Summary',
    ])

    const [row] = rows(result.tree)
    const header = findAll(row, (node) => node.tagName === 'th')[0]
    const [detail] = findAll(result.tree, (node) => prop(node, 'dataEntryDetail') !== undefined)
    const [button] = findAll(row, (node) => node.tagName === 'button')

    expect(prop(header, 'scope')).toBe('row')
    expect(prop(row, 'dataKind')).toBe('option')
    expect(findAll(header, (node) => node.tagName === 'a')[0].properties.href).toBe('#options-a')
    expect(prop(detail, 'hidden')).toBe(true)
    expect(prop(findAll(detail, (node) => node.tagName === 'td')[0], 'colSpan')).toBe(3)
    expect(prop(button, 'ariaExpanded')).toBe('false')
    expect(prop(button, 'ariaControls')).toEqual([prop(detail, 'id')])
    expect(prop(button, 'type')).toBe('button')
    expect(result.html).not.toContain('treegrid')
  })

  it('tree: disclosure buttons control child rows; rows deeper than expand are hidden', async () => {
    const result = await render(TREE)
    const [remote, create, quota] = rows(result.tree)
    const toggle = (row: Element) => findAll(row, (node) => prop(node, 'dataDocsToggle') === 'children')[0]

    expect([remote, create, quota].map((row) => prop(row, 'hidden') ?? false)).toEqual([false, false, true])
    expect(prop(toggle(remote), 'ariaExpanded')).toBe('true')
    expect(prop(toggle(remote), 'ariaControls')).toEqual([prop(create, 'id')])
    expect(prop(toggle(create), 'ariaExpanded')).toBe('false')
    expect(prop(toggle(create), 'ariaControls')).toEqual([prop(quota, 'id')])
    // The open detail of a hidden row stays hidden until its row is shown.
    expect(prop(findAll(result.tree, (node) => prop(node, 'dataEntryDetail') === prop(quota, 'id'))[0], 'hidden')).toBe(true)
    // Tree rows show the name relative to the parent; args follow the name.
    expect(toString(findAll(create, (node) => node.tagName === 'th')[0])).toContain('create <name>')
  })

  it('tree: expand="all" (default) hides nothing but closed details; expand="none" shows the top level only', async () => {
    const all = await render(TREE.replace(' expand="1"', ''))
    const none = await render(TREE.replace(' expand="1"', ' expand="none"'))

    expect(rows(all.tree).map((row) => prop(row, 'hidden') ?? false)).toEqual([false, false, false])
    expect(rows(none.tree).map((row) => prop(row, 'hidden') ?? false)).toEqual([false, true, true])
    // quota has open: its detail is visible when its row is.
    expect(findAll(all.tree, (node) => prop(node, 'dataEntryDetail') === 'cmds-remote-create-quota')[0].properties.hidden).toBeUndefined()
  })

  it('list: the same entries as stacked blocks, children nested', async () => {
    const result = await render(TREE.replace('kind="commands"', 'kind="commands" layout="list"'))
    const blocks = findAll(result.tree, (node) => node.tagName === 'div' && prop(node, 'dataEntry') !== undefined)
    const children = findAll(result.tree, (node) => (node.properties.className)?.includes('vl-md-entry-children') ?? false)

    expect(findAll(result.tree, (node) => node.tagName === 'table')).toEqual([])
    expect(blocks.map((block) => prop(block, 'id'))).toEqual(['cmds-remote', 'cmds-remote-create', 'cmds-remote-create-quota'])
    expect(children.map((node) => [prop(node, 'id'), prop(node, 'hidden') ?? false])).toEqual([
      ['cmds-remote--children', false],
      ['cmds-remote-create--children', true],
    ])
  })

  it('emits stack, dense, striped, filter and theme hooks', async () => {
    const result = await render('::docs-table{stack="never" dense striped filter="Find…" theme="panel"}\n| A | B |\n| - | - |\n| a | 1 |\n| b | 2 |')
    const [wrapper] = findAll(result.tree, (node) => prop(node, 'dataDirective') === 'docs-table')

    expect(wrapper.properties).toMatchObject({ dataDense: '', dataFilter: 'Find…', dataStack: 'never', dataStriped: '', dataTheme: 'panel' })
    expect(wrapper.properties.className).toEqual(expect.arrayContaining(['vl-md-docs-table', 'vl-md-docs-table--theme-panel', 'vl-md-docs-table--dense']))
    expect(rows(result.tree).map((row) => (row.properties.className as string[]).includes('vl-md-docs-row--alt'))).toEqual([false, true])
  })

  it('applies palettes like other directives', async () => {
    const result = await render('::docs-table{palette="sky"}\n| A | B |\n| - | - |\n| a | 1 |')

    expect(String(findAll(result.tree, (node) => prop(node, 'dataDirective') === 'docs-table')[0].properties.style)).toContain('--pmd-')
  })

  it('ships index.css compiled from index.scss (pnpm build:styles)', () => {
    const result = spawnSync(process.execPath, ['scripts/build-styles.mjs', '--check'], { encoding: 'utf8' })

    // Sass is only reachable in the dev workspace (through Next.js).
    if (/Cannot find module 'sass'|next\/package\.json/.test(result.stderr)) return

    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(fs.existsSync(path.resolve('src/components/MarkdownRenderer/index.css.map'))).toBe(false)
  })

  it('ships CSS that shows hidden rows without scripting and in print, and stacks narrow tables', () => {
    for (const file of ['src/components/MarkdownRenderer/index.css', 'src/components/MarkdownRenderer/index.scss']) {
      const css = fs.readFileSync(path.resolve(file), 'utf8')

      // !important: Tailwind's preflight hides [hidden] with !important.
      expect(css, file).toMatch(/@media \(scripting: none\) \{\s*\.vl-md-docs-table tr\[hidden\] \{\s*display: table-row !important;/)
      expect(css, file).toMatch(/@media print \{\s*\.vl-md-docs-table tr\[hidden\] \{\s*display: table-row !important;/)
      expect(css, file).toContain('@container (max-width: 36rem)')
      expect(css, file).toMatch(/\.vl-md-docs-table\[data-stack="?auto"?\]/)
      expect(css, file).toContain('container-type: inline-size')
    }
  })

  it('renders a standalone :::entry as a reference block', async () => {
    const result = await render(':::entry[GET /v1/items]{kind="endpoint" perm="items.read" since="1.0" theme="muted"}\nLists items.\n\nDetails.\n:::')
    const [block] = findAll(result.tree, (node) => prop(node, 'dataDirective') === 'entry')

    expect(result.diagnostics).toEqual([])
    expect(block.properties).toMatchObject({ id: 'get-v1-items', dataKind: 'endpoint', dataTheme: 'muted' })
    expect(toString(block)).toContain('Since 1.0')
    expect(toString(block)).toContain('Perm')
    expect(result.entries).toEqual([
      {
        id: 'get-v1-items',
        name: 'GET /v1/items',
        depth: 0,
        fields: { perm: 'items.read', since: '1.0' },
        key: 'GET /v1/items',
        kind: 'endpoint',
        line: 1,
        path: ['GET /v1/items'],
        summary: 'Lists items.',
        values: { perm: 'items.read', since: '1.0' },
      },
    ])
  })
})

describe('docs-table: typed fields', () => {
  it('renders the name as code with its anchor, types as chips, defaults as code, and badges', async () => {
    const result = await render(
      [
        ':::docs-table[T]{kind="options"}',
        '',
        '| Option | Type | Default | Summary |',
        '| --- | --- | --- | --- |',
        '| `--mode` | `off\\|on\\|size` | `off` | Mode. |',
        '| `size` | `n` | | Size. |',
        '',
        ':::entry[--mode]{since="1.2" deprecated required args="<m>" platform="linux"}',
        'Mode.',
        ':::',
        '',
        ':::',
      ].join('\n'),
    )
    const [mode] = rows(result.tree)
    const chips = findAll(mode, (node) => (node.properties.className)?.includes('vl-md-docs-type') ?? false)
    const badges = findAll(mode, (node) => (node.properties.className)?.includes('vl-md-docs-badge') ?? false)

    expect(chips.map((chip) => toString(chip))).toEqual(['off', 'on', 'size'])
    // A type naming another entry of the table links to it.
    expect(findAll(mode, (node) => node.tagName === 'a' && prop(node, 'href') === '#t-size')).toHaveLength(1)
    expect(toString(findAll(mode, (node) => prop(node, 'dataField') === 'default' && node.tagName === 'td')[0])).toBe('off')
    expect(badges.map((badge) => toString(badge))).toEqual(['Since 1.2', 'Deprecated', 'Required'])
    expect(toString(findAll(mode, (node) => prop(node, 'dataField') === 'args' && node.tagName === 'span')[0])).toBe('<m>')

    const detail = findAll(result.tree, (node) => prop(node, 'dataEntryDetail') === 't-mode')[0]

    expect(findAll(detail, (node) => node.tagName === 'dt').map((node) => toString(node))).toEqual(['Platform'])
  })

  it('shows an unknown field as a column when listed in columns, else as a labelled line', async () => {
    const markdown = ':::docs-table{columns="perm,summary"}\n\n:::entry[x]{perm="admin" scope="replica"}\nX.\n:::\n\n:::'
    const result = await render(markdown)

    expect(findAll(result.tree, (node) => node.tagName === 'th' && prop(node, 'scope') === 'col').map((node) => toString(node))).toEqual([
      'Name',
      'Perm',
      'Summary',
    ])
    expect(findAll(result.tree, (node) => node.tagName === 'dt').map((node) => toString(node))).toEqual(['Scope'])
  })

  it('turns matrix cells into labelled marks', async () => {
    const result = await render('::docs-table{kind="matrix"}\n| Feature | Linux | macOS | Win |\n| --- | --- | --- | --- |\n| Mount | yes | partial | no |')

    expect(findAll(result.tree, (node) => prop(node, 'dataValue') !== undefined).map((node) => [prop(node, 'dataValue'), toString(node)])).toEqual([
      ['yes', 'Yes'],
      ['partial', 'Partial'],
      ['no', 'No'],
    ])
  })

  it('keeps code and type attribute values literal and parses the others as Markdown', async () => {
    const result = await render(':::docs-table\n\n:::entry[x]{args="<remote>" type="a|<b>" note="*see* `y`"}\nX.\n:::\n\n:::')
    const [entry] = result.entries

    expect(entry.values).toEqual({ type: 'a|<b>', args: '<remote>', note: 'see y' })
    expect(result.html).toContain('&#x3C;remote>')
    expect(result.html).toContain('<em>see</em>')
  })
})

describe('docs-table: kinds and presets', () => {
  it('has the built-in kinds as data, generic by default', () => {
    expect(Object.keys(BUILT_IN_DOCS_KINDS)).toEqual([
      'commands',
      'env',
      'errors',
      'exit-codes',
      'fields',
      'generic',
      'matrix',
      'options',
      'params',
      'paths',
      'problems',
      'returns',
      'terms',
    ])
    expect(resolveDocsKind('fields')).toMatchObject({ columns: ['name', 'type', 'default', 'summary'], layout: 'tree', tree: '.' })
    expect(resolveDocsKind('options')?.fields.summary).toMatchObject({ prose: true, render: 'markdown' })
    expect(resolveDocsKind('commands')?.entryKinds).toEqual([{ kind: 'option', prefix: '-' }])
  })

  it('maps headers through aliases (case-insensitive), else their slug', async () => {
    const result = await render('::docs-table{kind="paths"}\n| Path | OWNER | Permissions | Purpose | Notes here |\n| - | - | - | - | - |\n| `/a` | `root` | `0700` | A. | n |')

    expect(result.entries[0].fields).toEqual({ mode: '`0700`', 'notes-here': 'n', owner: '`root`' })
    expect(result.entries[0].summary).toBe('A.')
  })

  it('reports unknown kinds and unknown columns', async () => {
    const result = await render('::docs-table{kind="nope" columns="name,missing,summary"}\n| A | Summary |\n| - | - |\n| a | b |')

    expect(codes(result.diagnostics)).toEqual(['unknown-kind', 'unknown-column'])
    expect(findAll(result.tree, (node) => prop(node, 'dataDirective') === 'docs-table')[0].properties.dataKind).toBe('generic')
  })

  it('accepts kinds from config: new kinds, and changes to built-in ones', async () => {
    const config: MarkdownRenderConfig = {
      docs: {
        kinds: {
          options: { fields: { summary: { aliases: ['effect'], label: 'What it does' } } },
          permissions: { columns: ['name', 'scope', 'summary'], entry: 'permission', fields: { scope: { render: 'code' } } },
        },
      },
    }
    const options = await render(':::docs-table{kind="options"}\n\n:::entry[--a]\nA.\n:::\n\n:::', config)
    const aliased = await render('::docs-table{kind="options"}\n| Option | Effect |\n| - | - |\n| `--a` | Does a. |', config)
    const custom = await render(':::docs-table{kind="permissions"}\n\n:::entry[replica.read]{scope="replica"}\nRead.\n:::\n\n:::', config)

    expect(findAll(options.tree, (node) => node.tagName === 'th' && prop(node, 'scope') === 'col').map((node) => toString(node))).toEqual([
      'Name',
      'What it does',
    ])
    expect(aliased.entries[0].summary).toBe('Does a.')
    expect(custom.diagnostics).toEqual([])
    expect(rows(custom.tree)[0].properties.dataKind).toBe('permission')
    expect(findAll(custom.tree, (node) => node.tagName === 'td' && prop(node, 'dataField') === 'scope')[0].children).toMatchObject([
      { tagName: 'code' },
    ])
    expect(lintMarkdownDirectives(':::docs-table{kind="permissions"}\n:::entry[a]\nx\n:::\n:::', { docs: config.docs })).toEqual([])
    expect(codes(lintMarkdownDirectives(':::docs-table{kind="permissions"}\n:::entry[a]\nx\n:::\n:::'))).toEqual(['unknown-kind'])
  })

  it('layers kinds and presets like themes (plugin, collection, render)', () => {
    const merged = mergeMarkdownRenderConfigs(
      { directives: { presets: { flags: { use: 'docs-table' } } }, docs: { kinds: { options: { description: 'one', fields: { a: { label: 'A' } } } } } },
      { directives: { presets: { env: { attributes: { kind: 'env' }, use: 'docs-table' } } }, docs: { kinds: { options: { fields: { b: { label: 'B' } } } } } },
    )

    expect(merged?.docs?.kinds?.options).toEqual({ description: 'one', fields: { a: { label: 'A' }, b: { label: 'B' } } })
    expect(Object.keys(merged?.directives?.presets ?? {})).toEqual(['flags', 'env'])
  })

  const PRESETS: MarkdownRenderConfig = {
    directives: {
      presets: {
        callout: { use: 'docs-table' },
        flags: { attributes: { kind: 'options', layout: 'list' }, use: 'docs-table' },
        nope: { use: 'mermaid' },
      },
    },
  }

  it('accepts presets in both forms in the renderer; written attributes win', async () => {
    const result = await render(
      '::flags[A]{layout="table"}\n| Option | Summary |\n| - | - |\n| `--a` | A. |\n\n:::flags[B]\n\n:::entry[--b]\nB.\n:::\n\n:::',
      PRESETS,
    )
    const wrappers = findAll(result.tree, (node) => prop(node, 'dataDirective') === 'docs-table')

    expect(wrappers.map((node) => [prop(node, 'dataKind'), prop(node, 'dataLayout')])).toEqual([
      ['options', 'table'],
      ['options', 'list'],
    ])
    // Presets that shadow a directive or name an unknown one are ignored and reported once.
    expect(codes(result.diagnostics)).toEqual(['preset-config', 'preset-config'])
  })

  it('accepts presets in the linter, the close labels and the completions', () => {
    const markdown = ':::flags[B]\n\n:::entry[--b]\nB.\n:::\n\n:::\n\n::flags\n| A | B |\n| - | - |\n| a | b |'
    const editorConfig = createEditorDirectiveConfig(PRESETS)

    expect(lintMarkdownDirectives(markdown, { directives: PRESETS.directives })).toEqual([])
    expect(lintMarkdownDirectives(markdown).map((diagnostic) => diagnostic.message)).toContain('Unknown directive "flags".')
    expect(getDirectiveCloseLabels(markdown, PRESETS).map((label) => label.label)).toEqual(['endentry', 'endflags'])
    expect(readEditorDirectiveConfig({ payloadMarkdown: editorConfig })?.directives).toEqual(PRESETS.directives)
    expect(getDirectiveCompletionOptions(editorConfig).map((option) => option.label)).toEqual(
      expect.arrayContaining([':::flags', '::flags']),
    )
    expect(getDirectiveAttributeCompletionOptions('flags', editorConfig).map((option) => option.label)).toContain('kind')
    expect(getDirectiveThemeValueCompletionOptions('flags', 'layout', editorConfig).map((option) => option.label)).toEqual([
      'table',
      'tree',
      'list',
    ])
  })

  it('completes kind values, including configured kinds', () => {
    const labels = (name: string, config = {}) =>
      getDirectiveThemeValueCompletionOptions(name, 'kind', config).map((option) => option.label)

    expect(labels('docs-table')).toContain('exit-codes')
    expect(labels('docs-table', { docs: { kinds: { permissions: {} } } })).toContain('permissions')
    expect(labels('entry')).toEqual(expect.arrayContaining(['option', 'command', 'field']))
  })
})

describe('docs-table: bindings (syntax only)', () => {
  it('parses from, keep, omit and complete and carries from and fact into entries', async () => {
    const markdown =
      '::docs-table[Del]{kind="options" from="cli:user remove" keep="--x:type" omit="--json" complete}\n| Option | Type | fact |\n| - | - | - |\n| `--x <u>` | `user` | |\n| Dry run | `flag` | `cli:user remove --dry-run` |\n| `--y` | | y-rel |'
    const result = await render(markdown)
    const [model] = extractDocsTableModels(markdown)

    expect(result.diagnostics).toEqual([])
    expect(model).toMatchObject({ complete: true, from: 'cli:user remove', keep: [{ field: 'type', row: '--x' }], omit: ['--json'] })
    expect(result.entries.map((entry) => [entry.key, entry.fact, entry.table?.from])).toEqual([
      ['--x', undefined, 'cli:user remove'],
      ['Dry run', 'cli:user remove --dry-run', 'cli:user remove'],
      ['--y', 'cli:user remove y-rel', 'cli:user remove'],
    ])
    // The fact column is never rendered, nor part of the text.
    expect(result.html).not.toContain('fact')
    expect(result.html).not.toContain('cli:user')
    expect(result.text).not.toContain('cli:user')
    // Blank is "", absent is left out.
    expect(result.entries[2].fields).toEqual({ type: '' })
  })

  it('reports malformed bindings as invalid-binding on the right line', async () => {
    const markdown =
      '::docs-table{from="nocolon" keep="x" complete="maybe"}\n| A | fact |\n| - | - |\n| a | :bad |\n\n::docs-table{omit="z"}\n| A | B |\n| - | - |\n| a | b |\n\n:::entry[e]{fact="relative"}\nx\n:::'
    const result = await render(markdown)

    expect(result.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.line])).toEqual([
      ['invalid-binding', 1],
      ['invalid-binding', 1],
      ['invalid-binding', 1],
      ['invalid-binding', 4],
      ['invalid-binding', 6],
      ['invalid-binding', 11],
    ])
    expect(lintMarkdownDirectives(markdown).map((diagnostic) => [diagnostic.code, diagnostic.line])).toEqual(
      result.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.line]),
    )
  })

  it('never reads facts: rendering is the same with or without bindings', async () => {
    const bound = await render('::docs-table{from="cli:x"}\n| A | B |\n| - | - |\n| a | b |')
    const plain = await render('::docs-table\n| A | B |\n| - | - |\n| a | b |')

    expect(bound.html).toBe(plain.html)
  })
})

describe('docs-table: entries output', () => {
  it('lists tables in source order, rows in tree order, and nested tables after their host table', async () => {
    const result = await render(
      [
        ':::entry[first]',
        'Standalone.',
        ':::',
        '',
        ':::docs-table[Outer]',
        '',
        ':::entry[a]',
        'A.',
        '',
        'Inner table:',
        '',
        '::docs-table[Inner]',
        '| Name | B |',
        '| - | - |',
        '| `in` | x |',
        '',
        ':::',
        '',
        ':::entry[b]',
        'B.',
        ':::',
        '',
        ':::',
      ].join('\n'),
    )

    expect(result.entries.map((entry) => entry.id)).toEqual(['first', 'outer-a', 'outer-b', 'inner-in'])
    expect(result.entries.map((entry) => entry.table?.caption)).toEqual([undefined, 'Outer', 'Outer', 'Inner'])
  })

  it('is exported from payload-markdown/render with its type and returned by renderMarkdown', async () => {
    const source = fs.readFileSync(path.resolve('src/exports/render.ts'), 'utf8')
    const result = await renderMarkdown(OPTIONS_TABLE, { settings: false })

    expect(source).toContain('DocEntry')
    expect(result.entries.map((entry) => entry.id)).toEqual(['orbit-remote-retention-set-mode', 'orbit-remote-retention-set-keep-count'])
    expect(result.entries[0]).toMatchObject({
      fields: { type: '`off\\|daily-snapshots\\|remote-history`', range: '' },
      values: { type: 'off|daily-snapshots|remote-history', range: '' },
    })
  })
})

describe('docs-table: sanitisation', () => {
  it('sanitises hostile cell, label and attribute content; only the scaffold is trusted', async () => {
    const result = await render(
      [
        ':::docs-table[<img src=x onerror=alert(1)>]{kind="options" filter="\\"><script>alert(1)</script>"}',
        '',
        '| Option | Summary |',
        '| --- | --- |',
        '| `--a` | <script>alert(1)</script> [x](javascript:alert(1)) <img src=x onerror=alert(2)> |',
        '| <b data-vl-docs-row="0" onclick="x">b</b> | <div data-vl-docs-fields>forged</div> |',
        '',
        ':::entry[--a]{note="<img src=x onerror=alert(3)>" link="[y](javascript:alert(4))" id="a\\"><script>"}',
        'Body <iframe src="https://evil.example"></iframe>',
        ':::',
        '',
        ':::',
      ].join('\n'),
    )

    const elements = findAll(result.tree, () => true)

    expect(elements.filter((node) => ['iframe', 'script'].includes(node.tagName))).toEqual([])
    for (const node of elements) {
      expect(Object.keys(node.properties).filter((name) => /^on/i.test(name)), node.tagName).toEqual([])
      expect(String(node.properties.href ?? ''), node.tagName).not.toMatch(/^javascript:/i)
    }

    // Authored text in attributes stays text: escaped, never markup.
    expect(result.html).toContain('data-filter="&#x22;><script>alert(1)</script>"')
    expect(result.html).toContain('<caption>&#x3C;img src=x onerror=alert(1)></caption>')

    // The forged marker inside raw HTML did not become a field.
    expect(result.entries.map((entry) => entry.name)).toEqual(['--a', 'b'])
    expect(result.entries[0].id).toBe('a-script')
  })
})

describe('docs-table: performance', () => {
  function bigTree(rows: number) {
    const lines = [':::docs-table[Big]{kind="commands" layout="tree" expand="1"}', '']

    for (let index = 0; index < rows / 3; ++index)
      lines.push(
        `:::entry[command-${index}]{args="<x>"}`,
        `Summary of command ${index}.`,
        '',
        `Detail of command ${index} with \`code\` and a [link](https://example.com/${index}).`,
        '',
        `:::entry[--flag-${index}]{type="a|b|c" default="a"}`,
        'Flag summary.',
        '',
        'Flag detail.',
        ':::',
        '',
        `:::entry[--other-${index}]{type="n"}`,
        'Other summary.',
        ':::',
        '',
        ':::',
        '',
      )

    return [...lines, ':::'].join('\n')
  }

  function plainTables(rows: number) {
    const lines: string[] = []

    for (let index = 0; index < rows / 3; ++index)
      lines.push(
        '| Command | Summary |',
        '| --- | --- |',
        `| \`command-${index}\` | Summary of command ${index}. |`,
        `| \`--flag-${index}\` | Flag summary. |`,
        `| \`--other-${index}\` | Other summary. |`,
        '',
        `Detail of command ${index} with \`code\` and a [link](https://example.com/${index}).`,
        '',
        'Flag detail.',
        '',
      )

    return lines.join('\n')
  }

  async function time(markdown: string) {
    const samples: number[] = []

    for (let run = 0; run < 5; ++run) {
      const start = performance.now()
      await renderMarkdownDocument(markdown)
      samples.push(performance.now() - start)
    }

    // The fastest run: load on a shared CI runner only ever adds time, so the minimum is the
    // sample closest to the real cost and keeps the ratios below from tripping on a busy machine.
    return Math.min(...samples)
  }

  it('renders a 300-row tree with detail bodies in time comparable to plain tables', async () => {
    const tree = bigTree(300)
    const plain = plainTables(300)

    await renderMarkdownDocument(tree)
    const treeTime = await time(tree)
    const plainTime = await time(plain)
    const result = await renderMarkdownDocument(tree)

    expect(result.entries).toHaveLength(300)
    expect(treeTime).toBeLessThan(Math.max(plainTime * 4, 200))
  })

  it('scales linearly (no quadratic passes)', async () => {
    await renderMarkdownDocument(bigTree(150))
    const small = await time(bigTree(150))
    const large = await time(bigTree(600))

    expect(large / small).toBeLessThan(8)
  })
})

describe('docs-table: spec and vectors', () => {
  it('adds the two directives, the kinds, the binding grammar and comparison rules to the spec', () => {
    const spec = getDirectiveSpec()
    const docsTable = spec.directives.find((directive) => directive.name === 'docs-table')
    const entry = spec.directives.find((directive) => directive.name === 'entry')

    expect(docsTable?.attributes.find((attribute) => attribute.name === 'kind')).toEqual({ name: 'kind', type: 'string', format: 'kind' })
    expect(docsTable?.attributes.find((attribute) => attribute.name === 'layout')).toMatchObject({ type: 'enum', values: ['table', 'tree', 'list'] })
    expect(entry).toMatchObject({ kind: 'container', openAttributes: true })
    expect(Object.keys(spec.docsTable.kinds)).toEqual(Object.keys(BUILT_IN_DOCS_KINDS))
    expect(spec.docsTable.diagnostics).toEqual([
      'docs-table-no-table',
      'docs-table-multiple-tables',
      'duplicate-entry',
      'entry-field-conflict',
      'unknown-kind',
      'unknown-column',
      'invalid-binding',
      'entry-outside-table-with-children',
      'docs-table-too-deep',
      'duplicate-key',
      'entry-unmatched',
      'invalid-id',
      'entry-attribute-typo',
    ])
    expect(spec.docsTable.bindings.comparison.booleans).toEqual({ false: ['false', 'no', 'off'], true: ['true', 'yes', 'on'] })
    expect(spec.presets).toEqual({})
  })

  it('includes site kinds and presets when given', () => {
    const spec = getDirectiveSpec({
      directives: { presets: { flags: { attributes: { kind: 'options', open: true }, use: 'docs-table' } } },
      docs: { kinds: { permissions: { entry: 'permission' } } },
    })

    expect(spec.presets).toEqual({ flags: { attributes: { kind: 'options', open: 'true' }, use: 'docs-table' } })
    expect(spec.docsTable.kinds.permissions).toMatchObject({ entry: 'permission', layout: 'table' })
  })

  it('builds vectors whose entries match a render and whose diagnostics the linter repeats', async () => {
    const vectors = await buildDocsTableVectors()

    expect(vectors.format).toBe(DOCS_TABLE_VECTORS_FORMAT)
    expect(vectors.vectors.map((vector) => vector.name)).toEqual(DOCS_TABLE_VECTOR_INPUTS.map((input) => input.name))

    for (const vector of vectors.vectors) {
      const rendered = await renderMarkdownDocument(vector.markdown, vector.config ?? {})

      expect(rendered.entries, vector.name).toEqual(vector.entries)

      for (const table of vector.tables)
        for (const row of table.rows) {
          for (const cell of Object.values(row.cells)) expect(cell.blank, vector.name).toBe(cell.value === '')
          if (row.implicit) expect(row.fact, vector.name).toBeUndefined()
        }
    }
  })

  it('covers the grammar edges the native tool needs', () => {
    expect(DOCS_TABLE_VECTOR_INPUTS.map((input) => input.name)).toEqual(
      expect.arrayContaining([
        'leaf-form',
        'leaf-form-blank-line',
        'leaf-form-multiline-attributes',
        'leaf-form-without-table',
        'container-table',
        'nested-entries',
        'join-table-and-entries',
        'tree-synthesis',
        'fact-column',
        'unbound-rows-in-bound-table',
        'escaped-pipes-and-code',
        'code-fence-is-not-a-directive',
        'markers-inside-a-list',
        'presets',
        'configured-kind',
      ]),
    )
  })
})

describe('docs-table: end-to-end sample', () => {
  const sample = fs.readFileSync(path.resolve('dev/golden/reference-sample.md'), 'utf8')

  it('renders a config-keys tree, a joined options table and a three-level command tree without diagnostics', async () => {
    const result = await render(sample)
    const byId = new Map(result.entries.map((entry) => [entry.id, entry]))

    expect(result.diagnostics).toEqual([])
    expect(lintMarkdownDirectives(sample)).toEqual([])

    // Config keys: dotted names nest, parents are synthesised or filled by an entry.
    expect(byId.get('configuration-keys-server')).toMatchObject({ depth: 0, synthetic: true })
    expect(byId.get('configuration-keys-server-tls')).toMatchObject({ depth: 1, summary: expect.stringContaining('TLS') })
    expect(byId.get('configuration-keys-server-tls')?.synthetic).toBeUndefined()
    expect(byId.get('configuration-keys-storage-s3-bucket')).toMatchObject({ depth: 2, key: 'storage.s3.bucket' })

    // Options: the joined entry adds a field and the detail.
    expect(byId.get('exampled-serve-log-level')).toMatchObject({
      fields: { type: '`error\\|warn\\|info\\|debug`', default: '`info`', env: 'EXAMPLED_LOG' },
      key: '--log-level',
      table: { from: 'cli:serve', kind: 'options' },
    })
    expect(byId.get('exampled-serve-config-file')?.key).toBe('--config')

    // Commands: three levels.
    expect(
      result.entries.filter((entry) => entry.table?.caption === 'exampled CLI').map((entry) => [entry.name, entry.depth, entry.kind]),
    ).toEqual([
      ['user', 0, 'command'],
      ['user add', 1, 'command'],
      ['--role', 2, 'option'],
      ['--email', 2, 'option'],
      ['user remove', 1, 'command'],
      ['--yes', 2, 'option'],
      ['status', 0, 'command'],
    ])

    // Every entry id is an element id in the HTML, exactly once.
    for (const entry of result.entries) expect(result.html.split(`id="${entry.id}"`).length - 1, entry.id).toBe(1)
  })
})

describe('docs-table: robustness', () => {
  const hostilePath = (segments: number) =>
    `::docs-table{kind="fields"}\n| Key | Meaning |\n| --- | --- |\n| \`${Array.from({ length: segments }, () => 'a').join('.')}\` | Deep. |`

  it('caps tree depth: a 5,000-segment path gives at most 16 rows, reported once', async () => {
    const result = await render(hostilePath(5000))

    expect(result.entries.length).toBe(DOCS_MAX_DEPTH)
    expect(Math.max(...result.entries.map((entry) => entry.depth))).toBe(DOCS_MAX_DEPTH - 1)
    expect(codes(result.diagnostics)).toEqual(['docs-table-too-deep'])
    expect(codes(lintMarkdownDirectives(hostilePath(5000)))).toEqual(['docs-table-too-deep'])
  })

  it('keeps output linear in the path length (work done, not time)', async () => {
    const small = await render(hostilePath(1000))
    const large = await render(hostilePath(4000))

    // Same rows; the output grows with the input (4x), not with its square.
    expect(large.entries.length).toBe(small.entries.length)
    expect(large.html.length / small.html.length).toBeLessThan(4.5)
    expect(JSON.stringify(large.entries).length / JSON.stringify(small.entries).length).toBeLessThan(4.5)
  })

  it('caps nested entry blocks at the same depth', async () => {
    const depth = 24
    const markdown = [
      ':::docs-table{kind="commands"}',
      ...Array.from({ length: depth }, (_, index) => `:::entry[level${index}]\nLevel ${index}.`),
      ...Array.from({ length: depth }, () => ':::'),
      ':::',
    ].join('\n')
    const result = await render(markdown)

    expect(Math.max(...result.entries.map((entry) => entry.depth))).toBe(DOCS_MAX_DEPTH - 1)
    expect(result.entries.length).toBe(depth)
    expect(codes(result.diagnostics)).toEqual(['docs-table-too-deep'])
  })

  it('never caches unknown kind names', () => {
    const before = getResolvedDocsKindCacheSize()

    for (let index = 0; index < 500; ++index) {
      expect(resolveDocsKind(`no-such-kind-${index}`)).toBeUndefined()
      expect(findDocsKindForEntry(`no-such-entry-${index}`)).toBeUndefined()
    }

    expect(getResolvedDocsKindCacheSize()).toBeLessThanOrEqual(Math.max(before, Object.keys(BUILT_IN_DOCS_KINDS).length))
  })

  it('makes hostile #id values safe and reports the change', async () => {
    const markdown = [
      ':::docs-table[T]{#__NEXT_DATA__}',
      ':::entry[a]{#__next_f}',
      'A.',
      ':::',
      ':::entry[b]{#dataLayer}',
      'B.',
      ':::',
      ':::entry[c]{#-}',
      'C.',
      ':::',
      ':::',
    ].join('\n')
    const result = await render(markdown)
    const ids = findAll(result.tree, (node) => typeof node.properties.id === 'string').map((node) => node.properties.id)

    expect(ids).toEqual(['next-data', 'next-f', 'datalayer', 'next-data-c'])
    expect(result.html).not.toMatch(/id="(?:__next_f|__NEXT_DATA__|dataLayer)"/)
    expect(result.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.line])).toEqual([
      ['invalid-id', 1],
      ['invalid-id', 2],
      ['invalid-id', 5],
      ['invalid-id', 8],
    ])
    expect(lintMarkdownDirectives(markdown).map((diagnostic) => [diagnostic.code, diagnostic.line])).toEqual([
      ['invalid-id', 1],
      ['invalid-id', 2],
      ['invalid-id', 5],
      ['invalid-id', 8],
    ])
  })

  it('joins an un-coded <positional> in a name cell with the entry label', async () => {
    const result = await render(
      ':::docs-table{kind="commands"}\n| Command | Summary |\n| --- | --- |\n| set <remote> | Change. |\n\n:::entry[set <remote>]\nChange.\n\nMore.\n:::\n:::',
    )

    expect(result.entries.map((entry) => entry.name)).toEqual(['set <remote>'])
    expect(result.diagnostics).toEqual([])
    expect(toString(findAll(result.tree, (node) => prop(node, 'dataField') === 'name' && node.tagName === 'th' && prop(node, 'scope') === 'row')[0])).toContain('set <remote>')
  })

  it('reports rows sharing a binding key, resolved by an explicit fact', async () => {
    const table = (fact: string) =>
      `::docs-table{kind="commands" from="cli:remote"}\n| Command | Summary | fact |\n| --- | --- | --- |\n| \`set <a>\` | One. | |\n| \`set <b>\` | Many. | ${fact} |`

    expect(codes((await render(table(''))).diagnostics)).toEqual(['duplicate-key'])
    expect(codes(lintMarkdownDirectives(table('')))).toEqual(['duplicate-key'])
    expect(codes((await render(table('set-many'))).diagnostics)).toEqual([])
  })

  it('takes rows from the pipe table, not a raw HTML table before it', async () => {
    const result = await render(
      ':::docs-table[T]\n\n<table><tr><td>raw cell</td></tr></table>\n\n| Name | Summary |\n| --- | --- |\n| `a` | From the pipe table. |\n\n:::',
    )

    expect(result.entries.map((entry) => [entry.name, entry.summary])).toEqual([['a', 'From the pipe table.']])
    expect(result.html).toContain('raw cell')
    expect(toString(rows(result.tree)[0])).toContain('From the pipe table.')
  })

  it('reserves companion ids only for rows that have them', async () => {
    const result = await render(':::docs-table[T]\n:::entry[a]\nA.\n:::\n:::entry[b]\nB.\n\nMore about b.\n:::\n:::')
    const ids = findAll(result.tree, (node) => typeof node.properties.id === 'string').map((node) => node.properties.id)

    expect(ids).toEqual(['t-a', 't-b', 't-b--name', 't-b--detail'])
  })

  it('reserves colliding ids with a counter: the same suffixes, linear lookups', () => {
    let lookups = 0
    const used = new (class extends Set<string> {
      override has(value: string) {
        lookups += 1
        return super.has(value)
      }
    })()
    const reserve = createIdRegistry({ type: 'root', children: [] }, used)
    const ids = Array.from({ length: 2000 }, () => reserve(['entry'])[0])

    expect(ids.slice(0, 3)).toEqual(['entry', 'entry-1', 'entry-2'])
    expect(ids[1999]).toBe('entry-1999')
    expect(lookups).toBeLessThan(2000 * 3)
  })
})

describe('the unbound marker (fact = "-")', () => {
  const markdown = DOCS_TABLE_VECTOR_INPUTS.find((input) => input.name === 'unbound-marker')!.markdown

  it('gives a row no explicit id, no implicit id and no diagnostic', async () => {
    const rendered = await renderMarkdownDocument(markdown)
    const vector = (await buildDocsTableVectors()).vectors.find((entry) => entry.name === 'unbound-marker')!
    const rows = vector.tables[0].rows

    // The only diagnostic is the existing hint for an entry that joins no row.
    expect(rendered.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['entry-unmatched'])
    expect(lintMarkdownDirectives(markdown).map((diagnostic) => diagnostic.code)).toEqual(['entry-unmatched'])
    expect(rendered.entries.map((entry) => entry.fact)).toEqual([undefined, undefined, undefined, undefined, undefined])
    expect(rendered.html).not.toContain('>-<')
    expect(rows.map((row) => [row.name, row.implicit, row.fact])).toEqual([
      ['add <name>', 'cli:remote add', undefined],
      ['add <url>', undefined, { raw: '-', unbound: true }],
      ['Coming soon', undefined, { raw: '`-`', unbound: true }],
      ['Notes', undefined, { raw: '-', unbound: true }],
    ])
  })

  it('is published in the spec', () => {
    expect(getDirectiveSpec().docsTable.bindings.unbound.marker).toBe('-')
  })
})
