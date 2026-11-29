import type { Element, Nodes } from 'hast'

import { fromHtml } from 'hast-util-from-html'
import { toString } from 'hast-util-to-string'
import { visit } from 'unist-util-visit'
import { describe, expect, it, vi } from 'vitest'

import type { MarkdownRenderConfig } from '../src/types/core'

import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'
import { mergeMarkdownRenderConfigs, resolveMarkdownRenderConfig } from '../src/runtime/index'

/** `:::related` (proposal 7.8): a list of links rendered as compact cards. */

const RELATED = [
  ':::related',
  '- [Remotes](/guide/remotes) How replicas find each other.',
  '- [Sync settings](/reference/configuration#sync)',
  ':::',
].join('\n')

/** Elements with the class (`.name` selectors only). */
function selectAll(selector: string, tree: Nodes): Element[] {
  const name = selector.slice(1)
  const found: Element[] = []

  visit(tree, 'element', (node) => {
    const className = node.properties.className

    if (Array.isArray(className) && className.includes(name)) found.push(node)
  })

  return found
}

async function render(markdown: string, config: MarkdownRenderConfig = {}) {
  const result = await renderMarkdownDocument(markdown, config)
  const tree = fromHtml(result.html, { fragment: true })

  return { ...result, tree }
}

function cards(tree: ReturnType<typeof fromHtml>) {
  return selectAll('.vl-md-related-item', tree).map((item) => ({
    description: selectAll('.vl-md-related-description', item).map((node) => toString(node)).join(''),
    href: selectAll('.vl-md-related-link', item)[0]?.properties.href,
    plain: (item.properties.className as string[]).includes('vl-md-related-item--plain'),
    title: selectAll('.vl-md-related-link', item).map((node) => toString(node)).join(''),
  }))
}

describe('related: output', () => {
  it('renders one card per list item: the first link is the title, the rest the description', async () => {
    const { diagnostics, html, tree } = await render(RELATED)

    expect(diagnostics).toEqual([])
    expect(cards(tree)).toEqual([
      { description: 'How replicas find each other.', href: '/guide/remotes', plain: false, title: 'Remotes' },
      { description: '', href: '/reference/configuration#sync', plain: false, title: 'Sync settings' },
    ])
    expect(html).toContain(
      '<nav aria-label="Related" class="vl-md-related vl-md-related--theme-default my-6" data-directive="related" data-theme="default" data-vl-layout="related"><p class="vl-md-related-title">Related</p><ul class="not-prose vl-md-related-list" role="list">',
    )
  })

  it('pins the exact card HTML', async () => {
    const { html } = await render(':::related\n- [Remotes](/guide/remotes) How replicas find each other.\n:::')

    expect(html).toBe(
      '<nav aria-label="Related" class="vl-md-related vl-md-related--theme-default my-6" data-directive="related" data-theme="default" data-vl-layout="related"><p class="vl-md-related-title">Related</p><ul class="not-prose vl-md-related-list" role="list">\n<li class="vl-md-related-item"><a href="/guide/remotes" class="vl-md-related-link">Remotes</a><div class="vl-md-related-description"><p class="vl-md-related-summary">How replicas find each other.</p></div></li>\n</ul></nav>',
    )
  })

  it('renders the title as a label: not a heading, not in the TOC or heading ids', async () => {
    const { headings, html } = await render(`# Page\n\n:::toc\n:::\n\n:::related[See also]\n- [Remotes](/guide/remotes)\n:::`)

    expect(headings.map((heading) => heading.text)).toEqual(['Page'])
    expect(html).toContain('<p class="vl-md-related-title">See also</p>')
    expect(html).toContain('aria-label="See also"')
    expect(html).not.toMatch(/<h\d[^>]*>See also/)
  })

  it('takes the label from title="…" too', async () => {
    const { html } = await render(':::related{title="Next steps"}\n- [Remotes](/guide/remotes)\n:::')

    expect(html).toContain('<p class="vl-md-related-title">Next steps</p>')
  })

  it('drops a leading separator and keeps inline Markdown and further blocks in the description', async () => {
    const { html, tree } = await render(
      [':::related', '- **[Remotes](/guide/remotes)**: how `orbit` finds [replicas](/guide/replicas).', '', '  More detail.', ':::'].join('\n'),
    )

    expect(cards(tree)).toEqual([
      { description: 'how orbit finds replicas.More detail.', href: '/guide/remotes', plain: false, title: 'Remotes' },
    ])
    expect(html).toContain('<code>orbit</code>')
    expect(html).toContain('<a href="/guide/replicas">replicas</a>')
    expect(html).not.toContain('<strong></strong>')
  })

  it('accepts em-dash separators and autolinks', async () => {
    const { tree } = await render(':::related\n- [Remotes](/guide/remotes) — How replicas find each other.\n- <https://example.com/orbit>\n:::')

    expect(cards(tree).map((card) => [card.title, card.description])).toEqual([
      ['Remotes', 'How replicas find each other.'],
      ['https://example.com/orbit', ''],
    ])
  })

  it('renders other content in place and items without a link as plain items', async () => {
    const { diagnostics, html, tree } = await render(
      ':::related\nRead these first.\n\n- [Remotes](/guide/remotes)\n- Remotes are described elsewhere.\n:::',
    )

    expect(html).toContain('<p>Read these first.</p>')
    expect(cards(tree).map((card) => card.plain)).toEqual([false, true])
    expect(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.line])).toEqual([['related-item-no-link', 5]])
  })

  it('renders content as is when there is no list of links', async () => {
    const { diagnostics, html } = await render(':::related\n- Remotes\n- Sync\n:::')

    expect(html).toContain('<ul>\n<li>Remotes</li>\n<li>Sync</li>\n</ul>')
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: 'related-no-links', line: 1, severity: 'warning', source: 'directive' }),
    ])
  })

  it('applies themes, palettes and #id', async () => {
    const { diagnostics, html } = await render(':::related{theme="plain" palette="slate" #see-also}\n- [Remotes](/guide/remotes)\n:::')

    expect(diagnostics).toEqual([])
    expect(html).toMatch(/^<nav id="see-also" aria-label="Related" class="vl-md-related vl-md-related--theme-plain my-6" data-directive="related" data-palette="slate" data-theme="plain" data-vl-layout="related" style="--pmd-/)
  })

  it('reports unknown themes and attributes like other directives', async () => {
    const { diagnostics } = await render(':::related{theme="loud" columns="2"}\n- [Remotes](/guide/remotes)\n:::')

    expect(diagnostics.map((diagnostic) => diagnostic.message).join('\n')).toMatch(/Unknown related theme "loud"|Unknown theme/)
    expect(diagnostics.map((diagnostic) => diagnostic.message).join('\n')).toContain('columns')
  })

  it('keeps the links in the render result, as ordinary Markdown links', async () => {
    const { links } = await render(RELATED)

    expect(links).toEqual([
      { kind: 'link', url: '/guide/remotes' },
      { kind: 'link', url: '/reference/configuration#sync' },
    ])
  })

  it('works with a lazily closed list and a loose list', async () => {
    for (const markdown of [
      ':::related\n- [Remotes](/guide/remotes)\n:::\nAfter.',
      ':::related\n- [Remotes](/guide/remotes)\n\n- [Sync](/guide/sync)\n\n:::',
    ]) {
      const { diagnostics, html, tree } = await render(markdown)

      expect(diagnostics, markdown).toEqual([])
      expect(cards(tree).every((card) => !card.plain && card.href), markdown).toBe(true)
      expect(html, markdown).not.toContain(':::')
    }
  })
})

describe('related: resolve.page', () => {
  const pages: Record<string, { description?: string; title?: string }> = {
    '/guide/remotes': { description: 'Resolved remotes description.', title: 'Resolved remotes' },
    '/guide/sync': { description: 'Resolved sync description.', title: 'Sync' },
    'https://example.com/orbit': { title: 'Orbit home' },
  }

  it('supplies a title for an empty or URL-only link text and a description for an item without one', async () => {
    const page = vi.fn((href: string) => pages[href])
    const { tree } = await render(
      [
        ':::related',
        '- [Remotes](/guide/remotes) Authored description.',
        '- [](/guide/sync)',
        '- <https://example.com/orbit>',
        '- [/guide/remotes](/guide/remotes)',
        ':::',
      ].join('\n'),
      { resolve: { page } },
    )

    expect(cards(tree).map((card) => [card.title, card.description])).toEqual([
      ['Remotes', 'Authored description.'],
      ['Sync', 'Resolved sync description.'],
      ['Orbit home', ''],
      ['Resolved remotes', 'Resolved remotes description.'],
    ])
    // The first card needs nothing; the URL the others link to is looked up once per render.
    expect(page.mock.calls.map(([href]) => href).sort()).toEqual(['/guide/remotes', '/guide/sync', 'https://example.com/orbit'])
  })

  it('accepts an async resolver and leaves the item as authored when it knows nothing', async () => {
    const { diagnostics, tree } = await render(':::related\n- [](/unknown)\n- [Remotes](/guide/remotes)\n:::', {
      resolve: { page: (href) => Promise.resolve(href === '/guide/remotes' ? pages[href] : null) },
    })

    expect(diagnostics).toEqual([])
    expect(cards(tree).map((card) => [card.title, card.description])).toEqual([
      ['', ''],
      ['Remotes', 'Resolved remotes description.'],
    ])
  })

  it('reports a failing resolver and renders what was authored', async () => {
    const { diagnostics, tree } = await render('Intro.\n\n:::related\n- [Remotes](/guide/remotes)\n:::', {
      resolve: {
        page: () => {
          throw new Error('offline')
        },
      },
    })

    expect(cards(tree)).toEqual([{ description: '', href: '/guide/remotes', plain: false, title: 'Remotes' }])
    expect(diagnostics).toEqual([
      // At the item whose lookup failed.
      expect.objectContaining({ code: 'related-resolve-failed', column: 1, line: 4, message: expect.stringContaining('offline'), severity: 'warning' }),
    ])
  })

  it('reaches the pipeline through the render config layers', async () => {
    const page = () => ({ description: 'From the host.' })
    const merged = mergeMarkdownRenderConfigs({ resolve: { ref: () => null } }, { variant: 'docs' }, { resolve: { page } })

    expect(merged?.resolve?.page).toBe(page)
    expect(merged?.resolve?.ref).toBeTypeOf('function')

    const resolved = resolveMarkdownRenderConfig({ resolve: { page }, settings: false, variant: 'docs' })
    const { tree } = await render(':::related\n- [Remotes](/guide/remotes)\n:::', resolved)

    expect(cards(tree)[0].description).toBe('From the host.')
  })
})

describe('related: editor linter', () => {
  it('reports the same codes on the same lines', async () => {
    const markdown = 'Intro.\n\n:::related\n- [Remotes](/guide/remotes)\n- Plain\n:::\n\n:::related\nNo links.\n:::'
    const rendered = await renderMarkdownDocument(markdown)
    const pick = (diagnostics: Array<{ code?: string; line?: number }>) => diagnostics.map((diagnostic) => `${diagnostic.line}:${diagnostic.code}`)

    expect(pick(lintMarkdownDirectives(markdown))).toEqual(['5:related-item-no-link', '8:related-no-links'])
    expect(pick(rendered.diagnostics)).toEqual(['5:related-item-no-link', '8:related-no-links'])
  })
})

describe('related: trust boundary', () => {
  it('ignores card markers written in raw HTML', async () => {
    const { html } = await render(
      ':::related\n- [Remotes](/guide/remotes)\n:::\n\n<ul data-vl-related-list><li data-vl-related-item="0"><a data-vl-related-link href="/x">x</a> y</li></ul>\n\n<nav data-vl-related="0" data-vl-layout="related">z</nav>',
    )

    expect(html).not.toContain('data-vl-related')
    expect(html.match(/vl-md-related-item/g)).toHaveLength(1)
    expect(html).toContain('<a href="/x">x</a>')
  })

  it('cannot smuggle a marker into a card list from a nested raw element', async () => {
    const { html } = await render(':::related\n- <a data-vl-related-link href="/evil">e</a> [Remotes](/guide/remotes)\n:::')

    expect(html).toContain('<a href="/guide/remotes" class="vl-md-related-link">Remotes</a>')
    expect(html).toContain('<a href="/evil">e</a>')
    expect(html).not.toContain('data-vl-related')
  })
})
