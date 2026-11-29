import type { Config } from 'payload'

import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { beforeEach, describe, expect, it } from 'vitest'

import { compileMarkdown } from '../src/core/renderMarkdown'
import {
  layoutDirectiveRegistry,
  parseDirectiveAttributes,
  parseDirectiveLine,
  resolveDirectiveTheme,
} from '../src/directives'
import { getDirectiveCloseLabels } from '../src/directives/closeLabels'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'
import {
  getDirectiveAttributeCompletionOptions,
  getDirectiveCompletionOptions,
  getDirectiveThemeValueCompletionOptions,
} from '../src/editor/directives/completions'
import { payloadMarkdownTheme } from '../src/editor/themes/payload'
import { DEFAULT_CODE_LANGS, payloadMarkdown } from '../src/index.ts'
import {
  clearPayloadMarkdownSettings,
  getPayloadMarkdownSettings,
  resolveMarkdownBlockDefaults,
  resolveMarkdownFieldDefaults,
} from '../src/runtime'
import { DIRECTIVE_SURFACE_DIVIDER_CLASS } from '../src/styles/directiveSurface'

const countLayout = (html: string, layout: string): number =>
  (html.match(new RegExp(`data-vl-layout="${layout}"`, 'g')) ?? []).length

// Rendered text with tags stripped, e.g. a highlighted code line split into spans.
const textContent = (html: string): string => html.replace(/<[^>]+>/g, '')

const countDirective = (html: string, directive: string): number =>
  (html.match(new RegExp(`data-directive="${directive}"`, 'g')) ?? []).length

const hasWarning = (warnings: string[], value: string): boolean =>
  warnings.some((warning) => warning.includes(value))

const fixtureIconConfig = {
  icons: {
    baseDir: 'tests/fixtures/icons',
    packs: [
      {
        alias: 'fa-duotone',
        path: 'fa-duotone',
      },
      {
        alias: 'brand',
        path: 'brand',
      },
    ],
  },
}

const countSyntaxNodes = (markdown: string, name: string): number => {
  const state = EditorState.create({
    doc: markdown,
    extensions: [payloadMarkdownTheme],
  })
  const tree = ensureSyntaxTree(state, state.doc.length, 1000)
  let count = 0

  tree?.iterate({
    enter(node) {
      if (node.name === name) ++count
    },
  })

  return count
}



describe('payloadMarkdown', () => {
  beforeEach(() => {
    clearPayloadMarkdownSettings()
  })

  it('registers plugin settings and applies inferred install behavior for field and block collections', async () => {
    const config: Config = {
      admin: {} as Config['admin'],
      collections: [
        {
          slug: 'posts',
          fields: [
            {
              name: 'title',
              type: 'text',
            },
          ],
        },
        {
          slug: 'pages',
          fields: [
            {
              name: 'layout',
              type: 'blocks',
              blocks: [
                {
                  slug: 'hero',
                  fields: [],
                },
              ],
            },
          ],
        },
      ],
    } as Config

    const plugin = payloadMarkdown({
      collections: {
        pages: true,
        posts: true,
      },
      config: {
        blocks: {
          size: 'md',
          variant: 'docs',
        },
        field: {
          size: 'lg',
          variant: 'blog',
        },
      },
    })

    const result = await plugin(config)

    const posts = result.collections?.find((collection) => collection.slug === 'posts')
    const pages = result.collections?.find((collection) => collection.slug === 'pages')

    expect(posts).toBeDefined()
    expect(pages).toBeDefined()

    // posts has no blocks field, so it should get a standalone markdown field by default
    expect(posts?.fields.some((field) => 'name' in field && field.name === 'content')).toBe(true)

    // pages has a blocks field, so it should get the markdown block installed into that blocks field
    const layoutField = pages?.fields.find((field) => 'name' in field && field.name === 'layout')

    expect(layoutField).toBeDefined()
    expect(layoutField && 'blocks' in layoutField && Array.isArray(layoutField.blocks)).toBe(true)
    expect(
      layoutField &&
        'blocks' in layoutField &&
        layoutField.blocks?.some((block) => block.slug === 'vlMdBlock'),
    ).toBe(true)

    // pages should not get a standalone markdown field by default because it already has a blocks field
    expect(pages?.fields.some((field) => 'name' in field && field.name === 'content')).toBe(false)

    // registry should be seeded
    const settings = getPayloadMarkdownSettings()

    expect(settings.enabled).toBe(true)
    expect(settings.collections.posts).toBe(true)
    expect(settings.collections.pages).toBe(true)

    // runtime config resolution should respect split field/block config
    expect(resolveMarkdownFieldDefaults('posts')).toMatchObject({
      size: 'lg',
      variant: 'blog',
    })

    expect(resolveMarkdownBlockDefaults('pages')).toMatchObject({
      size: 'md',
      variant: 'docs',
    })
  })

  it('passes configured icon packs into resolved render defaults', async () => {
    const config: Config = {
      admin: {} as Config['admin'],
      collections: [
        {
          slug: 'posts',
          fields: [],
        },
      ],
    } as unknown as Config

    const plugin = payloadMarkdown({
      collections: {
        posts: true,
      },
      icons: fixtureIconConfig.icons,
    })

    await plugin(config)

    expect(resolveMarkdownFieldDefaults('posts')?.icons).toEqual(fixtureIconConfig.icons)
  })

  it('respects explicit install overrides', async () => {
    const config: Config = {
      admin: {} as Config['admin'],
      collections: [
        {
          slug: 'pages',
          fields: [
            {
              name: 'layout',
              type: 'blocks',
              blocks: [],
            },
          ],
        },
      ],
    } as unknown as Config

    const plugin = payloadMarkdown({
      collections: {
        pages: {
          fieldName: 'body',
          installField: true,
          installIntoBlocks: false,
        },
      },
    })

    const result = await plugin(config)
    const pages = result.collections?.find((collection) => collection.slug === 'pages')

    expect(pages?.fields.some((field) => 'name' in field && field.name === 'body')).toBe(true)

    const layoutField = pages?.fields.find((field) => 'name' in field && field.name === 'layout')

    expect(
      layoutField &&
        'blocks' in layoutField &&
        Array.isArray(layoutField.blocks) &&
        layoutField.blocks.some((block) => block.slug === 'vlMdBlock'),
    ).toBe(false)
  })

  it('preserves custom markdown field options when installing a field', async () => {
    const config: Config = {
      admin: {} as Config['admin'],
      collections: [
        {
          slug: 'posts',
          fields: [],
        },
      ],
    } as unknown as Config

    const plugin = payloadMarkdown({
      collections: {
        posts: {
          field: {
            admin: {
              description: 'Author-facing Markdown body',
            },
            defaultValue: '# Draft',
            label: 'Body Markdown',
            localized: true,
            required: true,
          },
          fieldName: 'body',
          installField: true,
        },
      },
    })

    const result = await plugin(config)
    const posts = result.collections?.find((collection) => collection.slug === 'posts')
    const bodyField = posts?.fields.find((field) => 'name' in field && field.name === 'body')

    expect(bodyField).toMatchObject({
      name: 'body',
      type: 'text',
      admin: expect.objectContaining({
        description: 'Author-facing Markdown body',
      }),
      defaultValue: '# Draft',
      label: 'Body Markdown',
      localized: true,
      required: true,
    })
  })

  it('respects installField false for standalone collections', async () => {
    const config: Config = {
      admin: {} as Config['admin'],
      collections: [
        {
          slug: 'posts',
          fields: [],
        },
      ],
    } as unknown as Config

    const plugin = payloadMarkdown({
      collections: {
        posts: {
          fieldName: 'body',
          installField: false,
        },
      },
    })

    const result = await plugin(config)
    const posts = result.collections?.find((collection) => collection.slug === 'posts')

    expect(posts?.fields.some((field) => 'name' in field && field.name === 'body')).toBe(false)
    expect(posts?.fields.some((field) => 'name' in field && field.name === 'content')).toBe(false)
  })

  it('does not duplicate injected markdown field or markdown block', async () => {
    const config: Config = {
      admin: {} as Config['admin'],
      blocks: [
        {
          slug: 'vlMdBlock',
          fields: [],
        },
      ],
      collections: [
        {
          slug: 'pages',
          fields: [
            {
              name: 'content',
              type: 'textarea',
            },
            {
              name: 'layout',
              type: 'blocks',
              blocks: [
                {
                  slug: 'vlMdBlock',
                  fields: [],
                },
              ],
            },
          ],
        },
      ],
    } as unknown as Config

    const plugin = payloadMarkdown({
      collections: {
        pages: {
          installField: true,
          installIntoBlocks: true,
        },
      },
    })

    const result = await plugin(config)
    const pages = result.collections?.find((collection) => collection.slug === 'pages')

    expect(result.blocks?.filter((block) => block.slug === 'vlMdBlock').length).toBe(1)

    expect(
      pages?.fields.filter((field) => 'name' in field && field.name === 'content').length,
    ).toBe(1)

    const layoutField = pages?.fields.find((field) => 'name' in field && field.name === 'layout')

    expect(
      layoutField &&
        'blocks' in layoutField &&
        Array.isArray(layoutField.blocks) &&
        layoutField.blocks.filter((block) => block.slug === 'vlMdBlock').length,
    ).toBe(1)
  })

  it('resolves top-level and collection code and theme config outside wrapper config', async () => {
    const config: Config = {
      admin: {} as Config['admin'],
      collections: [
        {
          slug: 'posts',
          fields: [],
        },
      ],
    } as unknown as Config

    const plugin = payloadMarkdown({
      code: {
        enhanced: false,
        fullBleed: true,
        langs: [...DEFAULT_CODE_LANGS, 'latex'],
        lineNumbers: false,
        shikiTheme: 'github-light',
      },
      collections: {
        posts: {
          code: {
            lineNumbers: true,
          },
          themes: {
            card: {
              items: [
                {
                  name: 'postHeroCard',
                  classes: 'post-hero-card-classes',
                },
              ],
            },
          },
        },
      },
      config: {
        className: 'global-markdown-class',
      },
      themes: {
        card: {
          items: [
            {
              name: 'forge',
              classes: 'forge-card-classes',
            },
          ],
        },
      },
    })

    await plugin(config)

    const defaults = resolveMarkdownFieldDefaults('posts')

    expect(defaults?.className).toBe('global-markdown-class')
    expect(defaults?.code).toMatchObject({
      enhanced: false,
      fullBleed: true,
      lineNumbers: true,
      shikiTheme: 'github-light',
    })
    expect(defaults?.code?.langs).toContain('latex')
    expect(defaults?.themes?.card).toMatchObject({
      extendDefaults: true,
      items: expect.arrayContaining([
        expect.objectContaining({ name: 'forge' }),
        expect.objectContaining({ name: 'postHeroCard' }),
      ]),
    })
  })

  it('maps legacy config options into code while letting new code win at the same scope', async () => {
    const config: Config = {
      admin: {} as Config['admin'],
      collections: [
        {
          slug: 'posts',
          fields: [],
        },
      ],
    } as unknown as Config

    const plugin = payloadMarkdown({
      code: {
        enhanced: true,
        fullBleed: true,
        lineNumbers: true,
        shikiTheme: 'github-dark',
      },
      collections: {
        posts: true,
      },
      config: {
        fullBleedCode: false,
        options: {
          enhancedCodeBlocks: false,
          lineNumbers: false,
          theme: 'github-light',
        },
      },
    })

    await plugin(config)

    expect(resolveMarkdownFieldDefaults('posts')?.code).toMatchObject({
      enhanced: true,
      fullBleed: true,
      lineNumbers: true,
      shikiTheme: 'github-dark',
    })
  })

  it('merges collection config and lets collection themes override top-level theme names', async () => {
    const config: Config = {
      admin: {} as Config['admin'],
      collections: [
        {
          slug: 'posts',
          fields: [],
        },
      ],
    } as unknown as Config

    const plugin = payloadMarkdown({
      collections: {
        posts: {
          config: {
            className: 'posts-markdown',
            size: 'sm',
            variant: 'docs',
          },
          themes: {
            card: {
              items: [
                {
                  name: 'brand',
                  classes: 'posts-brand-card',
                },
              ],
            },
          },
        },
      },
      config: {
        className: 'global-markdown',
        size: 'lg',
        variant: 'blog',
      },
      themes: {
        card: {
          items: [
            {
              name: 'brand',
              classes: 'global-brand-card',
            },
          ],
        },
      },
    })

    await plugin(config)

    const defaults = resolveMarkdownFieldDefaults('posts')
    const resolvedBrandTheme = resolveDirectiveTheme('card', 'brand', defaults?.themes)

    expect(defaults).toMatchObject({
      className: 'global-markdown posts-markdown',
      size: 'sm',
      variant: 'docs',
    })
    expect(resolvedBrandTheme.classes).toBe('posts-brand-card')
  })
})

describe('layout directive registry', () => {
  it('centralizes existing directive definitions and close markers', () => {
    expect(layoutDirectiveRegistry.all.map((definition) => definition.name)).toEqual([
      'section',
      '2col',
      '3col',
      'cell',
      'button',
      'buttons',
      'badge',
      'badges',
      'callout',
      'details',
      'toc',
      'steps',
      'cards',
      'card',
      'tabs',
      'tab',
      'docs-table',
      'entry',
      'related',
      'index',
      'usage',
      'exchange',
    ])

    expect(layoutDirectiveRegistry.parseMarkdownLine(':::section')).toMatchObject({
      name: 'section',
      action: 'open',
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::2col')).toMatchObject({
      name: '2col',
      action: 'open',
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::3col')).toMatchObject({
      name: '3col',
      action: 'open',
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::cell')).toMatchObject({
      name: 'cell',
      action: 'open',
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::buttons{align="center"}')).toMatchObject({
      name: 'buttons',
      action: 'open',
      attributes: {
        align: 'center',
      },
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::badges{align="center"}')).toMatchObject({
      name: 'badges',
      action: 'open',
      attributes: {
        align: 'center',
      },
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::callout {variant="warning"}')).toMatchObject({
      name: 'callout',
      action: 'open',
      attributes: {
        variant: 'warning',
      },
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::details {title="Read more"}')).toMatchObject({
      name: 'details',
      action: 'open',
      attributes: {
        title: 'Read more',
      },
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::toc {title="Contents" depth="2"}')).toMatchObject({
      name: 'toc',
      action: 'open',
      attributes: {
        depth: '2',
        title: 'Contents',
      },
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::steps')).toMatchObject({
      name: 'steps',
      action: 'open',
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::cards {columns="2"}')).toMatchObject({
      name: 'cards',
      action: 'open',
      attributes: {
        columns: '2',
      },
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::card {title="Markdown Field"}')).toMatchObject({
      name: 'card',
      action: 'open',
      attributes: {
        title: 'Markdown Field',
      },
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::tabs {default="pnpm"}')).toMatchObject({
      name: 'tabs',
      action: 'open',
      attributes: {
        default: 'pnpm',
      },
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::tab {label="pnpm"}')).toMatchObject({
      name: 'tab',
      action: 'open',
      attributes: {
        label: 'pnpm',
      },
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::endcol')).toMatchObject({
      action: 'closeGrid',
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::endsection')).toMatchObject({
      action: 'closeSection',
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::end')).toMatchObject({
      action: 'closeSection',
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::')).toMatchObject({
      action: 'close',
    })
  })

  it('derives editor-only close labels from directive nesting', () => {
    const labels = getDirectiveCloseLabels(
      [
        ':::section',
        ':::cards',
        ':::card {title="One"}',
        'Content',
        ':::',
        ':::',
        ':::endsection',
        '',
        '```md',
        ':::card',
        ':::',
        '```',
        ':::2col',
        ':::card',
        ':::',
        ':::endcol',
        ':::section',
        ':::',
        ':::3col',
        ':::',
      ].join('\n'),
    )

    expect(
      labels.map(({ kind, label, line }) => ({
        kind,
        label,
        line,
      })),
    ).toEqual([
      { kind: 'widget', label: 'endcard', line: 5 },
      { kind: 'widget', label: 'endcards', line: 6 },
      { kind: 'suffix', label: 'endsection', line: 7 },
      { kind: 'widget', label: 'endcard', line: 15 },
      { kind: 'suffix', label: 'endcol', line: 16 },
      { kind: 'widget', label: 'endsection', line: 18 },
      { kind: 'widget', label: 'endcol', line: 20 },
    ])
  })

  it('highlights directive closers without requiring a blank line before them', () => {
    const markdown = [
      ':::card {eyebrow="Default child theme" title="Glass Card"}',
      'This card inherits `cardTheme="glass"` from the parent `:::cards` block.',
      ':::',
    ].join('\n')

    expect(countSyntaxNodes(markdown, 'DirectiveLine')).toBe(2)
  })

  it('highlights leaf directives separately from container directives', () => {
    const markdown = [
      '::button[Home]{href="/home"}',
      '::badge[npm]{type="npm" target="version" package="payload"}',
      '',
      ':::buttons',
      '::button[Docs]{href="/docs"}',
      ':::',
      '',
      '12:30pm',
      'localhost:8080',
      'std::filesystem::path',
      'ratio: 3:2',
    ].join('\n')

    expect(countSyntaxNodes(markdown, 'LeafDirectiveLine')).toBe(3)
    expect(countSyntaxNodes(markdown, 'DirectiveLine')).toBe(2)
  })

  it('highlights directive labels and expanded argument blocks', () => {
    const markdown = [
      '::button[Read Docs]{',
      '  href="/docs"',
      '  newTab=false',
      '}',
      '',
      ':::card[Fast Setup]{',
      '  theme="glass"',
      '}',
      'Install, configure, ship.',
      ':::',
    ].join('\n')

    expect(countSyntaxNodes(markdown, 'LeafDirectiveName')).toBe(1)
    expect(countSyntaxNodes(markdown, 'DirectiveName')).toBe(2)
    expect(countSyntaxNodes(markdown, 'DirectiveLabel')).toBe(2)
    expect(countSyntaxNodes(markdown, 'DirectiveAttributeName')).toBe(3)
    expect(countSyntaxNodes(markdown, 'DirectiveAttributeValue')).toBe(3)
    expect(countSyntaxNodes(markdown, 'DirectiveBrace')).toBe(4)
  })

  it('warns in editor diagnostics when section-scoped cards use child link overrides', () => {
    const diagnostics = lintMarkdownDirectives(`
:::cards {href="/overview"}
:::card {title="Ignored" href="/ignored"}
Ignored body.
:::
:::
`)

    expect(diagnostics.map((diagnostic) => diagnostic.message)).toContain(
      'Directive "cards" with linkScope="section" ignores child "card" link overrides.',
    )
  })

  it('parses directive attributes while keeping legacy layout markers stable', () => {
    expect(parseDirectiveLine(':::section {#hero .wide .dark tone="info" open}')).toMatchObject({
      name: 'section',
      attributes: {
        id: 'hero',
        class: 'wide dark',
        open: true,
        tone: 'info',
      },
      rawAttributes: '{#hero .wide .dark tone="info" open}',
      warnings: [],
    })

    expect(parseDirectiveAttributes('{class="from-key" .from-dot title=\'A title\'}')).toEqual({
      class: 'from-key from-dot',
      title: 'A title',
    })

    expect(layoutDirectiveRegistry.parseMarkdownLine(':::section {theme="panel"}')).toMatchObject({
      name: 'section',
      action: 'open',
      attributes: {
        theme: 'panel',
      },
    })
    expect(layoutDirectiveRegistry.parseMarkdownLine(':::section')).toMatchObject({
      name: 'section',
      action: 'open',
    })
  })

  it('parses directive labels and expanded multiline attributes', () => {
    expect(parseDirectiveLine(':::card[Fast Setup]{\n  theme="glass"\n}')).toMatchObject({
      name: 'card',
      attributes: {
        theme: 'glass',
      },
      label: 'Fast Setup',
    })

    expect(layoutDirectiveRegistry.parseMarkdownLine(':::card[Fast Setup]')).toMatchObject({
      name: 'card',
      action: 'open',
      label: 'Fast Setup',
    })
  })

  it('exposes public directive snippets from registry metadata', () => {
    const publicNames = layoutDirectiveRegistry
      .getPublicDefinitions()
      .map((definition) => definition.name)

    expect(publicNames).toEqual([
      'section',
      '2col',
      '3col',
      'cell',
      'button',
      'buttons',
      'badge',
      'badges',
      'callout',
      'details',
      'toc',
      'steps',
      'cards',
      'card',
      'tabs',
      'tab',
      'docs-table',
      'entry',
      'related',
      'index',
      'usage',
      'exchange',
    ])

    const completions = getDirectiveCompletionOptions()

    expect(completions.map((completion) => completion.label)).toEqual([
      ':::section',
      ':::2col',
      ':::3col',
      ':::cell',
      '::button',
      '::button_icon',
      '::button_full',
      ':::buttons',
      '::badge',
      ':::badges',
      ':::callout',
      ':::details',
      ':::toc',
      ':::steps',
      'Steps cards stack',
      'Steps cards grid',
      ':::cards',
      ':::card',
      ':::tabs',
      ':::tab',
      ':::docs-table',
      '::docs-table',
      ':::docs-table (entries)',
      ':::entry',
      ':::related',
      ':::index',
      ':::index (deprecated)',
      '::usage',
      '```usage',
      ':::exchange',
    ])
    expect(completions.map((completion) => completion.label)).not.toContain(':button')
    expect(completions.map((completion) => completion.label)).not.toContain(':::button')

    const buttonDefinition = layoutDirectiveRegistry.get('button')
    const buttonSnippets = [
      buttonDefinition?.editor.snippet,
      ...(buttonDefinition?.editor.snippets ?? []).map((snippet) => snippet.snippet),
    ].filter((snippet): snippet is string => typeof snippet === 'string')

    expect(buttonSnippets).toHaveLength(3)
    expect(buttonSnippets.every((snippet) => snippet.startsWith('::button['))).toBe(true)
    expect(buttonSnippets.every((snippet) => !snippet.includes('::button_icon'))).toBe(true)
    expect(buttonSnippets.every((snippet) => !snippet.includes('::button_full'))).toBe(true)
    expect(buttonSnippets[1]).toContain('icon="${@fa-duotone/book-open}"')
    expect(buttonSnippets[2]).toContain('ariaLabel="${}"')

    const snippets = layoutDirectiveRegistry.getPublicDefinitions().flatMap((definition) => [
      definition.editor.snippet,
      ...(definition.editor.snippets ?? []).map((snippet) => snippet.snippet),
    ])

    expect(snippets.some((snippet) => snippet.includes('${Content}'))).toBe(true)
    expect(snippets.some((snippet) => snippet.includes('::button[${Label}]'))).toBe(true)
    expect(snippets.some((snippet) => snippet.includes('::badge[${npm version}]'))).toBe(true)
    expect(snippets.some((snippet) => snippet.includes('${Step title}'))).toBe(true)
    expect(snippets.some((snippet) => snippet.includes(':::card[${Title}]'))).toBe(true)
    expect(snippets.some((snippet) => snippet.includes(':::tabs{'))).toBe(true)
    expect(snippets.every((snippet) => snippet.includes('${}'))).toBe(true)
  })

  it('exposes theme-aware attribute and value completions', () => {
    expect(getDirectiveAttributeCompletionOptions('card').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['href', 'linkScope', 'newTab', 'theme']))
    expect(getDirectiveAttributeCompletionOptions('cards').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['cardTheme', 'columns', 'href', 'linkScope', 'newTab', 'theme']))
    expect(getDirectiveAttributeCompletionOptions('button').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['ariaLabel', 'href', 'icon', 'iconPosition', 'newTab', 'size', 'variant']))
    expect(getDirectiveAttributeCompletionOptions('buttons').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['align', 'gap', 'stack']))
    expect(getDirectiveAttributeCompletionOptions('badge').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['href', 'newTab', 'package', 'path', 'src', 'target', 'type']))
    expect(getDirectiveAttributeCompletionOptions('badges').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['align', 'gap', 'wrap']))
    expect(getDirectiveAttributeCompletionOptions('steps').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['columns', 'layout', 'numbered', 'stepTheme', 'theme', 'variant']))
    expect(getDirectiveAttributeCompletionOptions('tabs').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['default', 'tabTheme', 'theme']))
    expect(getDirectiveAttributeCompletionOptions('tab').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['disabled', 'label', 'theme', 'value']))

    expect(getDirectiveThemeValueCompletionOptions('card', 'theme').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['default', 'cyan', 'glass']))
    expect(getDirectiveThemeValueCompletionOptions('card', 'linkScope').map((completion) => completion.label))
      .toEqual(['full', 'title'])
    expect(getDirectiveThemeValueCompletionOptions('card', 'newTab').map((completion) => completion.label))
      .toEqual(['true', 'false'])
    expect(getDirectiveThemeValueCompletionOptions('cards', 'cardTheme').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['default', 'cyan', 'glass']))
    expect(getDirectiveThemeValueCompletionOptions('cards', 'linkScope').map((completion) => completion.label))
      .toEqual(['section', 'card', 'title'])
    expect(getDirectiveThemeValueCompletionOptions('cards', 'newTab').map((completion) => completion.label))
      .toEqual(['true', 'false'])
    expect(getDirectiveThemeValueCompletionOptions('button', 'variant').map((completion) => completion.label))
      .toEqual(['primary', 'secondary', 'outline', 'ghost', 'link'])
    expect(getDirectiveThemeValueCompletionOptions('button', 'size').map((completion) => completion.label))
      .toEqual(['sm', 'md', 'lg'])
    expect(getDirectiveThemeValueCompletionOptions('button', 'iconPosition').map((completion) => completion.label))
      .toEqual(['left', 'right'])
    expect(getDirectiveThemeValueCompletionOptions('button', 'newTab').map((completion) => completion.label))
      .toEqual(['true', 'false'])
    expect(getDirectiveThemeValueCompletionOptions('buttons', 'align').map((completion) => completion.label))
      .toEqual(['left', 'center', 'right'])
    expect(getDirectiveThemeValueCompletionOptions('buttons', 'stack').map((completion) => completion.label))
      .toEqual(['mobile', 'always', 'never'])
    expect(getDirectiveThemeValueCompletionOptions('buttons', 'gap').map((completion) => completion.label))
      .toEqual(['sm', 'md', 'lg'])
    expect(getDirectiveThemeValueCompletionOptions('badge', 'type').map((completion) => completion.label))
      .toEqual(['static', 'npm', 'github', 'debian', 'apt'])
    expect(getDirectiveThemeValueCompletionOptions('badge', 'target').map((completion) => completion.label))
      .toEqual(['version', 'downloads', 'license', 'workflow', 'release', 'stars'])
    expect(getDirectiveThemeValueCompletionOptions('badge', 'interval').map((completion) => completion.label))
      .toEqual(['dw', 'dm', 'dy', 'dt'])
    expect(getDirectiveThemeValueCompletionOptions('badge', 'newTab').map((completion) => completion.label))
      .toEqual(['true', 'false'])
    expect(getDirectiveThemeValueCompletionOptions('badges', 'wrap').map((completion) => completion.label))
      .toEqual(['true', 'false'])
    expect(getDirectiveThemeValueCompletionOptions('steps', 'stepTheme').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['default', 'cyan', 'glass']))
    expect(getDirectiveThemeValueCompletionOptions('steps', 'layout').map((completion) => completion.label))
      .toEqual(['stack', 'grid'])
    expect(getDirectiveThemeValueCompletionOptions('steps', 'columns').map((completion) => completion.label))
      .toEqual(['1', '2', '3', '4', 'auto'])
    expect(getDirectiveThemeValueCompletionOptions('steps', 'variant').map((completion) => completion.label))
      .toEqual(['default', 'cards'])
    expect(getDirectiveThemeValueCompletionOptions('tabs', 'theme').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['default', 'glass', 'pills']))
    expect(getDirectiveThemeValueCompletionOptions('tabs', 'tabTheme').map((completion) => completion.label))
      .toEqual(expect.arrayContaining(['default', 'muted', 'glass']))
  })
})

describe('compileMarkdown layout directives', () => {
  it('renders a button as an anchor with label href default variant and default size', async () => {
    const result = await compileMarkdown('::button[Home]{href="/home"}')

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('<a')
    expect(result.html).toContain('data-directive="button"')
    expect(result.html).toContain('href="/home"')
    expect(result.html).toContain('pmd-button--primary')
    expect(result.html).toContain('pmd-button--md')
    expect(result.html).toContain('>Home</a>')
  })

  it('does not render unsupported button directive forms', async () => {
    const textDirective = await compileMarkdown(':button[Home]{href="/home"}')
    const containerDirective = await compileMarkdown(`
:::button{href="/home"}
Home
:::
`)

    expect(countDirective(textDirective.html, 'button')).toBe(0)
    expect(textDirective.html).toContain(':button[Home]{href="/home"}')
    expect(countDirective(containerDirective.html, 'button')).toBe(0)
    expect(containerDirective.html).toContain(':::button{href="/home"}')
  })

  it('does not treat autocomplete-only button aliases as real directives', async () => {
    const result = await compileMarkdown('::button_icon[Read Docs]{href="/docs"}')

    expect(hasWarning(result.warnings, 'Unknown directive "button_icon".')).toBe(true)
    expect(countDirective(result.html, 'button')).toBe(0)
    expect(result.html).toContain('::button_icon[Read Docs]{href="/docs"}')
  })

  it('renders multiline leaf button attributes', async () => {
    const result = await compileMarkdown(`
::button[Read Docs]{
  href="/docs"
  variant="secondary"
  size="lg"
}
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('href="/docs"')
    expect(result.html).toContain('pmd-button--secondary')
    expect(result.html).toContain('pmd-button--lg')
    expect(result.html).toContain('>Read Docs</a>')
  })

  it('leaves prose with colon-heavy text untouched by leaf directive parsing', async () => {
    const result = await compileMarkdown(`
Meeting at 12:30pm.

Local dev runs at localhost:8080.

Use \`std::filesystem::path\`.

Image ratio: 3:2.
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('12:30pm')
    expect(result.html).toContain('localhost:8080')
    expect(result.html).toContain('<code>std::filesystem::path</code>')
    expect(result.html).toContain('ratio: 3:2')
    expect(countDirective(result.html, 'button')).toBe(0)
  })

  it('leaves unknown leaf directives as markdown text with a diagnostic', async () => {
    const result = await compileMarkdown('::pill[Beta]{tone="info"}')

    expect(hasWarning(result.warnings, 'Unknown directive "pill".')).toBe(true)
    expect(result.html).toContain('::pill[Beta]{tone="info"}')
    expect(countDirective(result.html, 'button')).toBe(0)
  })

  it('renders new-tab button attributes', async () => {
    const result = await compileMarkdown(
      '::button[GitHub]{href="https://github.com/valkyrianlabs" newTab=true}',
    )

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('href="https://github.com/valkyrianlabs"')
    expect(result.html).toContain('target="_blank"')
    expect(result.html).toContain('rel="noopener noreferrer"')
  })

  it('renders button variant and size classes', async () => {
    const result = await compileMarkdown('::button[Docs]{href="/docs" variant="secondary" size="lg"}')

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('pmd-button--secondary')
    expect(result.html).toContain('pmd-button--lg')
    expect(result.html).toContain('data-variant="secondary"')
    expect(result.html).toContain('data-size="lg"')
  })

  it('renders a left button icon from a fixture icon pack', async () => {
    const result = await compileMarkdown(
      '::button[Home]{href="/home" icon="@fa-duotone/home"}',
      fixtureIconConfig,
    )

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('<svg')
    expect(result.html).toContain('pmd-button__icon')
    expect(result.html).toContain('pmd-button__icon--left')
    expect(result.html).toContain('aria-hidden="true"')
    expect(result.html).toContain('focusable="false"')
    expect(result.html.indexOf('pmd-button__icon--left')).toBeLessThan(result.html.indexOf('Home'))
  })

  it('renders a right button icon from a fixture icon pack', async () => {
    const result = await compileMarkdown(
      '::button[GitHub]{href="https://github.com/valkyrianlabs" icon="@brand/github" iconPosition="right"}',
      fixtureIconConfig,
    )

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('<svg')
    expect(result.html).toContain('pmd-button__icon--right')
    expect(result.html.indexOf('GitHub')).toBeLessThan(result.html.indexOf('pmd-button__icon--right'))
  })

  it('renders card and callout icons from fixture icon packs', async () => {
    const result = await compileMarkdown(
      `
:::card[Fast Setup]{icon="@fa-duotone/home"}
Install, configure, ship.
:::

:::callout[Heads up]{variant="warning" icon="@brand/github"}
Check credentials.
:::
`,
      fixtureIconConfig,
    )

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('pmd-card__icon')
    expect(result.html).toContain('pmd-callout__icon')
    expect(result.html.match(/<svg/g)?.length).toBe(2)
  })

  it('renders a comma-separated card icon list as one row of icons', async () => {
    const result = await compileMarkdown(
      ':::card[Linux]{eyebrow="amd64" icon="@fa-duotone/home, @brand/github"}\nBody.\n:::',
      fixtureIconConfig,
    )

    expect(result.warnings).toEqual([])
    expect(result.html).toMatch(/<div class="[^"]*pmd-card__icons[^"]* mt-4[^"]*">(<svg[^>]*pmd-card__icon[^>]*>[\s\S]*?<\/svg>){2}<\/div>/)
    expect(result.html.indexOf('pmd-card__icons')).toBeLessThan(result.html.indexOf('data-directive-title'))
  })

  it('spaces card icons below the eyebrow only when the card has one', async () => {
    const withEyebrow = await compileMarkdown(
      ':::card[Linux]{eyebrow="amd64" icon="@fa-duotone/home"}\nBody.\n:::',
      fixtureIconConfig,
    )
    const withoutEyebrow = await compileMarkdown(
      ':::card[Linux]{icon="@fa-duotone/home"}\nBody.\n:::',
      fixtureIconConfig,
    )

    expect(withEyebrow.warnings).toEqual([])
    expect(withEyebrow.html).toMatch(/<div class="[^"]*pmd-card__icons[^"]* mt-4[^"]*"><svg[^>]*pmd-card__icon/)
    expect(withoutEyebrow.warnings).toEqual([])
    expect(withoutEyebrow.html).toContain('pmd-card__icons')
    expect(withoutEyebrow.html).not.toMatch(/pmd-card__icons[^"]* mt-4/)
  })

  it('emits diagnostics for malformed unknown and missing button icons without crashing', async () => {
    const malformed = await compileMarkdown('::button[Bad]{href="/bad" icon="fa/home"}', fixtureIconConfig)
    const unknownPack = await compileMarkdown('::button[Bad]{href="/bad" icon="@unknown/home"}', fixtureIconConfig)
    const missingIcon = await compileMarkdown('::button[Bad]{href="/bad" icon="@fa-duotone/missing"}', fixtureIconConfig)

    expect(hasWarning(malformed.warnings, 'Malformed icon ref "fa/home"')).toBe(true)
    expect(hasWarning(unknownPack.warnings, 'Unknown icon pack "unknown"')).toBe(true)
    expect(hasWarning(missingIcon.warnings, 'Unknown icon "fa-duotone/missing"')).toBe(true)
    expect(missingIcon.html).toContain('>Bad</a>')
    expect(missingIcon.html).not.toContain('pmd-button__icon')
  })

  it('emits icon pack config diagnostics without blocking valid icons', async () => {
    const result = await compileMarkdown(
      '::button[GitHub]{href="https://github.com/valkyrianlabs" icon="@brand/github"}',
      {
        icons: {
          baseDir: 'tests/fixtures/icons',
          packs: [
            {
              alias: 'brand',
              path: 'brand',
            },
            {
              alias: 'brand',
              path: 'brand-copy',
            },
            {
              alias: '',
              path: 'brand',
            },
            {
              alias: 'unsafe',
              path: '../outside',
            },
            {
              alias: 'empty',
              path: '',
            },
          ],
        },
      },
    )

    expect(hasWarning(result.warnings, 'Duplicate icon pack alias "brand"')).toBe(true)
    expect(hasWarning(result.warnings, 'Icon pack aliases must not be empty.')).toBe(true)
    expect(hasWarning(result.warnings, 'Icon pack "unsafe" path must be a safe relative path.')).toBe(true)
    expect(hasWarning(result.warnings, 'Icon pack "empty" path must not be empty.')).toBe(true)
    expect(result.html).toContain('<svg')
    expect(result.html).toContain('>GitHub')
  })

  it('emits diagnostics for invalid button attributes', async () => {
    const missingHref = await compileMarkdown(
      '::button[Missing]{variant="banana" size="xl" iconPosition="center"}',
    )
    const iconOnly = await compileMarkdown('::button[]{href="/settings" icon="@fa-duotone/home"}')

    expect(hasWarning(missingHref.warnings, 'Directive "button" requires an href attribute.')).toBe(true)
    expect(hasWarning(missingHref.warnings, 'Invalid button variant "banana"')).toBe(true)
    expect(hasWarning(missingHref.warnings, 'Invalid button size "xl"')).toBe(true)
    expect(hasWarning(missingHref.warnings, 'Invalid button iconPosition "center"')).toBe(true)
    expect(hasWarning(iconOnly.warnings, 'Icon-only button requires an ariaLabel attribute.')).toBe(true)
  })

  it('emits did-you-mean diagnostics for unknown argument names', async () => {
    const result = await compileMarkdown('::button[Docs]{hrfe="/docs" varaint="primary"}')

    expect(hasWarning(result.warnings, 'Unknown attribute "hrfe" on "button". Did you mean "href"?')).toBe(true)
    expect(hasWarning(result.warnings, 'Unknown attribute "varaint" on "button". Did you mean "variant"?')).toBe(true)
  })

  it('renders buttons wrapper alignment stack and gap classes', async () => {
    const result = await compileMarkdown(`
:::buttons{align="center" stack="always" gap="lg"}
::button[Get started]{href="/docs"}
::button[GitHub]{href="https://github.com/valkyrianlabs" variant="secondary"}
:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'buttons')).toBe(1)
    expect(countDirective(result.html, 'button')).toBe(2)
    expect(result.html).toContain('pmd-buttons--align-center')
    expect(result.html).toContain('pmd-buttons--stack-always')
    expect(result.html).toContain('pmd-buttons--gap-lg')
    expect(result.html).toContain('href="/docs"')
    expect(result.html).toContain('href="https://github.com/valkyrianlabs"')
  })

  it('falls back invalid buttons options and reports diagnostics', async () => {
    const result = await compileMarkdown(`
:::buttons{align="middle" stack="sometimes" gap="huge"}
::button[Get started]{href="/docs"}
:::
`)

    expect(hasWarning(result.warnings, 'Invalid buttons align "middle"')).toBe(true)
    expect(hasWarning(result.warnings, 'Invalid buttons stack "sometimes"')).toBe(true)
    expect(hasWarning(result.warnings, 'Invalid buttons gap "huge"')).toBe(true)
    expect(result.html).toContain('pmd-buttons--align-left')
    expect(result.html).toContain('pmd-buttons--stack-mobile')
    expect(result.html).toContain('pmd-buttons--gap-md')
  })

  it('renders badges wrapper alignment gap and wrap classes', async () => {
    const result = await compileMarkdown(`
:::badges{align="center" gap="lg" wrap=false}
::badge[npm]{
  type="npm"
  target="version"
  package="@valkyrianlabs/payload-markdown"
}
:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'badges')).toBe(1)
    expect(countDirective(result.html, 'badge')).toBe(1)
    expect(result.html).toContain('pmd-badges--align-center')
    expect(result.html).toContain('pmd-badges--gap-lg')
    expect(result.html).toContain('pmd-badges--wrap-false')
    expect(result.html).toContain('pmd-badge')
  })

  it('renders npm version downloads and license badge URLs', async () => {
    const result = await compileMarkdown(`
::badge[npm]{
  type="npm"
  target="version"
  package="@valkyrianlabs/payload-markdown"
}
::badge[npm downloads]{
  type="npm"
  target="downloads"
  package="@valkyrianlabs/payload-markdown"
}
::badge[npm license]{
  type="npm"
  target="license"
  package="@valkyrianlabs/payload-markdown"
}
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('https://img.shields.io/npm/v/%40valkyrianlabs/payload-markdown')
    expect(result.html).toContain('https://img.shields.io/npm/dw/%40valkyrianlabs/payload-markdown')
    expect(result.html).toContain('https://img.shields.io/npm/l/%40valkyrianlabs/payload-markdown')
  })

  it('renders GitHub workflow badge URLs', async () => {
    const result = await compileMarkdown(`
::badge[build]{
  type="github"
  target="workflow"
  repo="valkyrianlabs/payload-markdown"
  workflow="deploy.yml"
}
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain(
      'https://img.shields.io/github/actions/workflow/status/valkyrianlabs/payload-markdown/deploy.yml',
    )
  })

  it('renders Debian and APT badge URLs', async () => {
    const result = await compileMarkdown(`
::badge[debian]{
  type="debian"
  target="version"
  package="curl"
}
::badge[apt]{
  type="apt"
  target="version"
  package="git"
}
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('https://img.shields.io/debian/v/curl')
    expect(result.html).toContain('https://img.shields.io/debian/v/git')
  })

  it('renders static badge URLs', async () => {
    const result = await compileMarkdown(`
::badge[docs]{
  type="static"
  label="docs"
  message="ready"
  color="blue"
}
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('https://img.shields.io/badge/docs-ready-blue')
  })

  it('renders Shields path escape hatch URLs with encoded query attributes', async () => {
    const result = await compileMarkdown(`
::badge[coverage]{
  path="badge/coverage-95-brightgreen"
  style="flat-square"
  labelColor="111"
}
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('https://img.shields.io/badge/coverage-95-brightgreen')
    expect(result.html).toContain('style=flat-square')
    expect(result.html).toContain('labelColor=111')
  })

  it('encodes a Shields path once whether it is written raw or copied pre-encoded', async () => {
    const raw = await compileMarkdown('::badge[coverage]{path="badge/coverage-95%-brightgreen"}')
    const encoded = await compileMarkdown('::badge[coverage]{path="badge/coverage-95%25-brightgreen"}')
    const spaced = await compileMarkdown('::badge[docs]{path="badge/read%20the-docs-blue"}')

    expect(raw.warnings).toEqual([])
    expect(encoded.warnings).toEqual([])
    expect(raw.html).toContain('src="https://img.shields.io/badge/coverage-95%25-brightgreen"')
    expect(encoded.html).toContain('src="https://img.shields.io/badge/coverage-95%25-brightgreen"')
    expect(spaced.html).toContain('src="https://img.shields.io/badge/read%20the-docs-blue"')
  })

  it('rejects Shields paths that decode to traversal or control characters', async () => {
    for (const path of ['badge/%2E%2E/x', 'badge/a%0Ab']) {
      const result = await compileMarkdown(`::badge[x]{path="${path}"}`)

      expect(result.html, path).not.toContain('img.shields.io')
    }
  })

  it('validates Shields src escape hatch host', async () => {
    const valid = await compileMarkdown(
      '::badge[custom]{src="https://img.shields.io/badge/custom-ok-blue"}',
    )
    const invalid = await compileMarkdown(
      '::badge[custom]{src="https://example.com/badge/custom-ok-blue"}',
    )

    expect(valid.warnings).toEqual([])
    expect(valid.html).toContain('https://img.shields.io/badge/custom-ok-blue')
    expect(hasWarning(invalid.warnings, 'src must use https://img.shields.io/')).toBe(true)
    expect(countDirective(invalid.html, 'badge')).toBe(0)
  })

  it('renders href and new-tab badge anchor behavior', async () => {
    const result = await compileMarkdown(`
::badge[npm]{
  type="npm"
  target="version"
  package="@valkyrianlabs/payload-markdown"
  href="https://www.npmjs.com/package/@valkyrianlabs/payload-markdown"
  newTab=true
}
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('<a')
    expect(result.html).toContain('data-directive="badge"')
    expect(result.html).toContain('href="https://www.npmjs.com/package/@valkyrianlabs/payload-markdown"')
    expect(result.html).toContain('target="_blank"')
    expect(result.html).toContain('rel="noopener noreferrer"')
    expect(result.html).toContain('<img')
    expect(result.html).not.toContain('link=')
  })

  it('emits diagnostics for invalid badge attrs without crashing', async () => {
    const missingPackage = await compileMarkdown('::badge[npm]{type="npm" target="version"}')
    const missingWorkflow = await compileMarkdown(
      '::badge[build]{type="github" target="workflow" repo="valkyrianlabs/payload-markdown"}',
    )
    const invalidWrapper = await compileMarkdown(`
:::badges{align="middle" gap="huge" wrap="maybe"}
::badge[npm]{type="npm" target="version" package="payload"}
:::
`)

    expect(hasWarning(missingPackage.warnings, 'requires package for type="npm"')).toBe(true)
    expect(hasWarning(missingWorkflow.warnings, 'requires workflow')).toBe(true)
    expect(hasWarning(invalidWrapper.warnings, 'Invalid badges align "middle"')).toBe(true)
    expect(hasWarning(invalidWrapper.warnings, 'Invalid badges gap "huge"')).toBe(true)
    expect(hasWarning(invalidWrapper.warnings, 'Invalid badges wrap "maybe"')).toBe(true)
    expect(invalidWrapper.html).toContain('pmd-badges--align-left')
    expect(invalidWrapper.html).toContain('pmd-badges--gap-md')
    expect(invalidWrapper.html).toContain('pmd-badges--wrap-true')
  })

  it('renders cards with default columns and multiple card children', async () => {
    const result = await compileMarkdown(`
:::cards

:::card {title="Markdown Field"}
Portable Markdown content with **live preview**.
:::

:::card {title="Layout Directives"}
Structured Markdown content.
:::

:::

After cards.
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'cards')).toBe(1)
    expect(countDirective(result.html, 'card')).toBe(2)
    expect(result.html).toContain('data-columns="3"')
    expect(result.html).toContain('data-directive-title="card"')
    expect(result.html).toContain('<strong>live preview</strong>')
    expect(result.html).toContain('<p>After cards.</p>')
    expect(result.html.indexOf('<p>After cards.</p>')).toBeGreaterThan(
      result.html.indexOf('data-directive="cards"'),
    )
  })

  it('renders card labels and expanded multiline card attributes', async () => {
    const result = await compileMarkdown(`
:::card[Fast Setup]{
  theme="glass"
}
Install, configure, ship.
:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'card')).toBe(1)
    expect(result.html).toContain('Fast Setup')
    expect(result.html).toContain('data-theme="glass"')
    expect(result.html).toContain('Install, configure, ship.')
  })

  it('keeps title attributes compatible while preferring matching labels silently', async () => {
    const oldStyle = await compileMarkdown(`
:::card {title="Legacy Title"}
Body.
:::
`)
    const matching = await compileMarkdown(`
:::card[Same Title]{title="Same Title"}
Body.
:::
`)

    expect(oldStyle.warnings).toEqual([])
    expect(oldStyle.html).toContain('Legacy Title')
    expect(matching.warnings).toEqual([])
    expect(matching.html).toContain('Same Title')
  })

  it('warns when directive labels conflict with title attributes', async () => {
    const result = await compileMarkdown(`
:::card[Preferred Title]{title="Other Title"}
Body.
:::
`)

    expect(hasWarning(result.warnings, 'Directive has both [Label] and title')).toBe(true)
    expect(result.html).toContain('Preferred Title')
    expect(result.html).not.toContain('Other Title')
  })

  it('renders cards with explicit columns and full-card links by default', async () => {
    const result = await compileMarkdown(`
:::cards {columns="2"}

:::card {eyebrow="Docs" title="Docs Mode" href="/docs"}
Read the docs.
:::

:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('data-columns="2"')
    expect(result.html).toContain('data-directive-eyebrow="card"')
    expect(result.html).toContain('data-link-scope="full"')
    expect(result.html).toContain('data-new-tab="false"')
    expect(result.html).toMatch(
      /<a href="\/docs" aria-label="Open Docs Mode" class="not-prose absolute inset-0 z-10 rounded-\[inherit\] [^"]*focus-visible:ring-2[^"]*" data-directive-link="card"><\/a>/,
    )
    expect(result.html).toContain('<h3 class="not-prose mb-3 text-lg font-semibold tracking-tight text-(--tw-prose-headings)" data-directive-title="card">Docs Mode</h3>')
    expect(result.html).toContain('Read the docs.')
  })

  it('supports section-scoped links on cards containers', async () => {
    const result = await compileMarkdown(`
:::cards {href="/overview" newTab}

:::card {title="First"}
First body.
:::

:::card {title="Second"}
Second body.
:::

:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('data-link-scope="section"')
    expect(result.html).toContain('data-new-tab="true"')
    expect(result.html).toMatch(
      /<a href="\/overview" rel="noopener noreferrer" target="_blank" aria-label="Open card section" class="not-prose absolute -inset-2 z-10 rounded-3xl [^"]*focus-visible:ring-2[^"]*" data-directive-link="cards"><\/a>/,
    )
    expect(result.html).not.toContain('data-directive-link="card"')
  })

  it('supports cards-level per-card link defaults and card overrides', async () => {
    const result = await compileMarkdown(`
:::cards {href="/docs" newTab linkScope="card"}

:::card {title="Inherited"}
Inherited body.
:::

:::card {title="Override" href="/custom" linkScope="title" newTab="false"}
Override body.
:::

:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('href="/docs" rel="noopener noreferrer" target="_blank"')
    expect(result.html).toContain('aria-label="Open Inherited"')
    expect(result.html).toMatch(/<a href="\/custom" class="rounded-sm transition-colors [^"]*">Override<\/a>/)
    expect(result.html).not.toContain('href="/custom" rel="noopener noreferrer" target="_blank"')
  })

  it('supports cards-level title link defaults', async () => {
    const result = await compileMarkdown(`
:::cards {href="/titles" linkScope="title"}

:::card {title="Title Link"}
Title body.
:::

:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toMatch(/<a href="\/titles" class="rounded-sm transition-colors [^"]*">Title Link<\/a>/)
    expect(result.html).not.toContain('data-directive-link="card"')
    expect(result.html).not.toContain('data-directive-link="cards"')
  })

  it('warns when section-scoped cards use child link overrides', async () => {
    const result = await compileMarkdown(`
:::cards {href="/overview"}

:::card {title="Ignored" href="/ignored"}
Ignored body.
:::

:::
`)

    expect(hasWarning(result.warnings, 'linkScope="section" ignores child "card" link overrides')).toBe(true)
    expect(result.html).toContain('href="/overview"')
    expect(result.html).not.toContain('href="/ignored"')
  })

  it('supports title-scoped card links and new tabs', async () => {
    const result = await compileMarkdown(`
:::card {title="External" href="https://example.com" linkScope="title" newTab}
External card body.
:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('data-link-scope="title"')
    expect(result.html).toContain('data-new-tab="true"')
    expect(result.html).toMatch(
      /<a href="https:\/\/example\.com" rel="noopener noreferrer" target="_blank" class="rounded-sm transition-colors [^"]*">External<\/a>/,
    )
    expect(result.html).not.toContain('data-directive-link="card"')
  })

  it('falls back invalid card columns and reports diagnostics', async () => {
    const result = await compileMarkdown(`
:::cards {columns="wide"}
:::card {title="Fallback"}
Body.
:::
:::
`)

    expect(hasWarning(result.warnings, 'Invalid cards columns "wide"')).toBe(true)
    expect(result.html).toContain('data-columns="3"')
    expect(countDirective(result.html, 'card')).toBe(1)
  })

  it('falls back invalid cards link scopes and reports diagnostics', async () => {
    const result = await compileMarkdown(`
:::cards {href="/fallback" linkScope="panel"}
:::card {title="Fallback"}
Body.
:::
:::
`)

    expect(hasWarning(result.warnings, 'Invalid cards linkScope "panel"')).toBe(true)
    expect(result.html).toContain('data-link-scope="card"')
    expect(result.html).toContain('data-directive-link="card"')
    expect(result.html).not.toContain('data-directive-link="cards"')
  })

  it('falls back invalid card link scopes and reports diagnostics', async () => {
    const result = await compileMarkdown(`
:::card {title="Fallback" href="/fallback" linkScope="panel"}
Body.
:::
`)

    expect(hasWarning(result.warnings, 'Invalid card linkScope "panel"')).toBe(true)
    expect(result.html).toContain('data-link-scope="full"')
    expect(result.html).toContain('data-directive-link="card"')
  })

  it('renders standalone card safely', async () => {
    const result = await compileMarkdown(`
:::card {title="Standalone" href="/standalone"}
Standalone body with [a link](https://example.com).
:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'card')).toBe(1)
    expect(result.html).toContain('href="/standalone"')
    expect(result.html).toContain('data-directive-link="card"')
    expect(result.html).toContain('href="https://example.com"')
  })

  it('preserves nested directives inside cards', async () => {
    const result = await compileMarkdown(`
:::cards {columns="1"}

:::card {title="Nested"}
:::callout {variant="tip" title="Tip"}
Nested callout.
:::

:::details {title="More"}
Nested details.
:::
:::

:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'cards')).toBe(1)
    expect(countDirective(result.html, 'card')).toBe(1)
    expect(countDirective(result.html, 'callout')).toBe(1)
    expect(countDirective(result.html, 'details')).toBe(1)
  })

  it('renders default directive theme hooks and data attributes', async () => {
    const result = await compileMarkdown(`
:::card {title="Default Theme"}
Body.
:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('data-theme="default"')
    expect(result.html).toContain('vl-md-card')
    expect(result.html).toContain('vl-md-card--theme-default')
  })

  it('resolves custom card themes with extendDefaults and override semantics', async () => {
    const result = await compileMarkdown(
      `
:::card {theme="forge" title="Forge"}
Body.
:::

:::card {theme="default" title="Override"}
Override body.
:::
`,
      {
        themes: {
          card: {
            items: [
              {
                name: 'forge',
                classes: 'forge-card-classes',
              },
              {
                name: 'default',
                classes: 'custom-default-card-classes',
              },
            ],
          },
        },
      },
    )

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('data-theme="forge"')
    expect(result.html).toContain('vl-md-card--theme-forge')
    expect(result.html).toContain('forge-card-classes')
    expect(result.html).toContain('custom-default-card-classes')
  })

  it('supports extendDefaults false for directive themes', async () => {
    const result = await compileMarkdown(
      `
:::card {title="Controlled"}
Body.
:::
`,
      {
        themes: {
          card: {
            extendDefaults: false,
            items: [
              {
                name: 'default',
                classes: 'controlled-card-theme',
              },
            ],
          },
        },
      },
    )

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('controlled-card-theme')
    expect(result.html).not.toContain('dark:bg-white/5')
  })

  it('falls back unknown themes and reports render diagnostics', async () => {
    const result = await compileMarkdown(`
:::card {theme="missing" title="Fallback"}
Body.
:::
`)

    expect(hasWarning(result.warnings, 'Unknown theme "missing" on "card"')).toBe(true)
    expect(result.html).toContain('data-theme="default"')
    expect(result.html).toContain('vl-md-card--theme-default')
  })

  it('applies cards cardTheme to child cards and allows child overrides', async () => {
    const result = await compileMarkdown(`
:::cards {theme="spacious" cardTheme="glass"}

:::card {title="Inherited"}
Inherited card body.
:::

:::card {theme="cyan" title="Override"}
Override card body.
:::

:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('data-directive="cards"')
    expect(result.html).toContain('data-theme="spacious"')
    expect(result.html).toContain('vl-md-cards--theme-spacious')
    expect(result.html).toContain('data-theme="glass"')
    expect(result.html).toContain('data-theme="cyan"')
    expect(result.html).toContain('vl-md-card--theme-glass')
    expect(result.html).toContain('vl-md-card--theme-cyan')
  })

  it('applies themes to callout details toc section and steps card variant', async () => {
    const result = await compileMarkdown(`
:::callout {theme="glass" variant="warning" title="Warning"}
Body.
:::

:::details {theme="glass" title="More"}
Body.
:::

:::toc {theme="compact"}
:::

## Heading

:::section {theme="panel"}
Section body.
:::endsection

:::steps {variant="cards" theme="cyan" stepTheme="emerald"}
### Step title
Step body.
:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('vl-md-callout--theme-glass')
    expect(result.html).toContain('vl-md-details--theme-glass')
    expect(result.html).toContain('vl-md-toc--theme-compact')
    expect(result.html).toContain('vl-md-section--theme-panel')
    expect(result.html).toContain('vl-md-steps--theme-cyan')
    expect(result.html).toContain('data-step-card')
    expect(result.html).toContain('vl-md-card--theme-emerald')
  })

  it('uses the shared directive surface border class across visible directive panels', async () => {
    const result = await compileMarkdown(`
:::card {title="Card"}
Card body.
:::

:::callout {variant="warning" title="Callout"}
Callout body.
:::

:::details {title="Details"}
Details body.
:::

:::toc
:::

## Heading

:::section {theme="panel"}
Section body.
:::endsection

:::tabs
:::tab {label="One"}
Tab body.
:::
:::

:::2col {theme="panel" cellTheme="panel"}
### First
Alpha

### Second
Beta
:::endcol

:::cell {theme="panel"}
Explicit cell panel.
:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('vl-md-card--theme-default')
    expect(result.html).toContain('vl-md-callout--theme-soft')
    expect(result.html).toContain('vl-md-details--theme-default')
    expect(result.html).toContain('vl-md-toc--theme-default')
    expect(result.html).toContain('vl-md-section--theme-panel')
    expect(result.html).toContain('vl-md-tabs--theme-default')
    expect(result.html).toContain('vl-md-tab--theme-default')
    expect(result.html).toContain('vl-md-columns--theme-panel')
    expect(result.html).toContain('vl-md-cell--theme-panel')
    expect(result.html).toContain(DIRECTIVE_SURFACE_DIVIDER_CLASS)
    expect(result.html).not.toContain('border-cyan-')
    expect(result.html).not.toContain('border-amber-')
    expect(result.html).not.toContain('border-red-')
  })

  it('renders tabs with triggers panels and first tab active by default', async () => {
    const result = await compileMarkdown(`
:::tabs

:::tab {label="First"}
First tab **content**.
:::

:::tab {label="Second"}
Second tab content.
:::

:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'tabs')).toBe(1)
    expect(result.html).toContain('role="tablist"')
    expect(result.html).toContain('role="tab"')
    expect(result.html).toContain('role="tabpanel"')
    expect(result.html).toContain('data-tab-trigger')
    expect(result.html).toContain('data-tab-panel')
    expect(result.html).toContain('data-tab-value="first"')
    expect(result.html).toContain('aria-selected="true"')
    expect(result.html).toContain('hidden')
    expect(result.html).toContain('<strong>content</strong>')
  })

  it('renders tab labels from bracket label syntax', async () => {
    const result = await compileMarkdown(`
:::tabs

:::tab[Install]
Install content.
:::

:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('data-tab-value="install"')
    expect(result.html).toContain('Install')
  })

  it('honors explicit tabs default and falls back invalid defaults with diagnostics', async () => {
    const valid = await compileMarkdown(`
:::tabs {default="npm"}

:::tab {label="pnpm" value="pnpm"}
pnpm content.
:::

:::tab {label="npm" value="npm"}
npm content.
:::

:::
`)

    expect(valid.warnings).toEqual([])
    expect(valid.html).toContain('data-default="npm"')
    expect(valid.html).toContain('data-tab-value="npm"')
    expect(valid.html).toContain('aria-selected="true"')

    const invalid = await compileMarkdown(`
:::tabs {default="missing"}

:::tab {label="pnpm" value="pnpm"}
pnpm content.
:::

:::
`)

    expect(hasWarning(invalid.warnings, 'Invalid tabs default "missing"')).toBe(true)
    expect(invalid.html).toContain('data-default="pnpm"')
  })

  it('handles duplicate tab values safely and reports diagnostics', async () => {
    const result = await compileMarkdown(`
:::tabs

:::tab {label="First" value="same"}
First content.
:::

:::tab {label="Second" value="same"}
Second content.
:::

:::
`)

    expect(hasWarning(result.warnings, 'Duplicate tab value "same"')).toBe(true)
    expect(result.html).toContain('data-tab-value="same"')
    expect(result.html).toContain('data-tab-value="same-1"')
    expect(result.html).toContain('tabs-panel-same-1')
  })

  it('preserves code fences and nested directives inside tab panels', async () => {
    const result = await compileMarkdown(`
:::tabs {default="code" theme="glass" tabTheme="muted"}

:::tab {label="Code" value="code"}
\`\`\`bash
pnpm add @valkyrianlabs/payload-markdown
\`\`\`
:::

:::tab {label="Nested" value="nested" theme="glass"}
:::callout {variant="tip" title="Inside tabs"}
Nested callout.
:::

:::details {title="More"}
Nested details.
:::

:::card {title="Nested card"}
Nested card.
:::
:::

:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('vl-md-tabs--theme-glass')
    expect(result.html).toContain('vl-md-tab--theme-muted')
    expect(result.html).toContain('vl-md-tab--theme-glass')
    expect(textContent(result.html)).toContain('pnpm add @valkyrianlabs/payload-markdown')
    expect(result.html).toContain('md-code-enhanced')
    expect(countDirective(result.html, 'callout')).toBe(1)
    expect(countDirective(result.html, 'details')).toBe(1)
    expect(countDirective(result.html, 'card')).toBe(1)
  })

  it('renders empty tabs and standalone tabs safely', async () => {
    const empty = await compileMarkdown(`
:::tabs
:::
`)
    const standalone = await compileMarkdown(`
:::tab {label="Standalone"}
Standalone body.
:::
`)

    expect(hasWarning(empty.warnings, 'Directive "tabs" has no child "tab" directives.')).toBe(true)
    expect(empty.html).toContain('No tabs configured.')
    expect(standalone.warnings).toEqual([])
    expect(countDirective(standalone.html, 'tab')).toBe(1)
    expect(standalone.html).toContain('Standalone body.')
  })

  it('renders stable heading anchors with deterministic duplicate slugs', async () => {
    const result = await compileMarkdown(`
## Install

## Install

### Configure Payload!
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('id="install"')
    expect(result.html).toContain('data-heading-anchor="install"')
    expect(result.html).toContain('id="install-1"')
    expect(result.html).toContain('data-heading-anchor="install-1"')
    expect(result.html).toContain('id="configure-payload"')
    expect(result.html).toContain('data-heading-anchor="configure-payload"')
  })

  it('renders toc links from generated heading anchors', async () => {
    const result = await compileMarkdown(`
:::toc
:::

# Guide

## Install

### Configure

#### Hidden deeper heading
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'toc')).toBe(1)
    expect(result.html).toContain('aria-label="On this page"')
    expect(result.html).toContain('href="#guide"')
    expect(result.html).toContain('href="#install"')
    expect(result.html).toContain('href="#configure"')
    expect(result.html).not.toContain('href="#hidden-deeper-heading"')
  })

  it('renders toc with custom title and depth', async () => {
    const result = await compileMarkdown(`
:::toc {title="Guide contents" depth="2"}
:::

# Overview

## Install

### Excluded
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('aria-label="Guide contents"')
    expect(result.html).toContain('data-title="Guide contents"')
    expect(result.html).toContain('href="#overview"')
    expect(result.html).toContain('href="#install"')
    expect(result.html).not.toContain('href="#excluded"')
  })

  it('falls back malformed toc depth and reports diagnostics', async () => {
    const result = await compileMarkdown(`
:::toc {depth="bad"}
:::

### Included by fallback depth

#### Excluded by fallback depth
`)

    expect(hasWarning(result.warnings, 'Invalid toc depth "bad"')).toBe(true)
    expect(result.html).toContain('href="#included-by-fallback-depth"')
    expect(result.html).not.toContain('href="#excluded-by-fallback-depth"')
  })

  it('renders steps as an ordered flow with nested markdown', async () => {
    const result = await compileMarkdown(`
:::steps

### Install the package

\`\`\`bash
pnpm add @valkyrianlabs/payload-markdown
\`\`\`

### Register the plugin

Add it to \`payload.config.ts\` with **markdown** enabled.

:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'steps')).toBe(1)
    expect(result.html).toContain('<ol')
    expect(result.html).toContain('data-step="1"')
    expect(result.html).toContain('data-step="2"')
    expect(result.html).toContain('id="install-the-package"')
    expect(textContent(result.html)).toContain('pnpm add @valkyrianlabs/payload-markdown')
    expect(result.html).toContain('<strong>markdown</strong>')
  })

  it('renders explicit default steps variant like the current ordered flow', async () => {
    const result = await compileMarkdown(`
:::steps {variant="default"}

### Install

Content.

### Configure

More content.

:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'steps')).toBe(1)
    expect(result.html).not.toContain('data-variant="cards"')
    expect(result.html).toContain('list-decimal')
    expect(result.html).toContain('data-step="1"')
    expect(result.html).toContain('data-step="2"')
  })

  it('renders card-variant steps with card-like step wrappers and code fences', async () => {
    const result = await compileMarkdown(`
:::steps {variant="cards"}

### Install

\`\`\`bash
pnpm install
\`\`\`

### Configure

Add it to \`payload.config.ts\`.

:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'steps')).toBe(1)
    expect(result.html).toContain('data-variant="cards"')
    expect(result.html).toContain('data-layout="stack"')
    expect(result.html).toContain('data-numbered="true"')
    expect(result.html).toContain('data-step-card')
    expect(result.html).toContain('data-step-number="1"')
    expect(result.html).toContain('data-step-number="2"')
    expect(result.html).toContain('data-step="1"')
    expect(result.html).toContain('m-0! list-none! gap-4 p-0!')
    expect(result.html).toContain('flex flex-col')
    expect(result.html).not.toContain('grid-cols-[repeat')
    expect(textContent(result.html)).toContain('pnpm install')
    expect(result.html).toContain('<code>payload.config.ts</code>')
  })

  it('renders card-variant steps as an explicit grid with columns', async () => {
    const result = await compileMarkdown(`
:::steps {variant="cards" layout="grid" columns="3" stepTheme="glass"}

### First

One.

### Second

Two.

### Third

Three.

:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('data-variant="cards"')
    expect(result.html).toContain('data-layout="grid"')
    expect(result.html).toContain('data-columns="3"')
    expect(result.html).toContain('data-numbered="true"')
    expect(result.html).toContain('calc((100%_-_2*2rem)/3)')
    expect(result.html).toContain('data-step-card')
    expect(result.html).toContain('data-step-number="3"')
    expect(result.html).toContain('vl-md-card--theme-glass')
  })

  it('suppresses visible numbers for card steps when numbered is false', async () => {
    const result = await compileMarkdown(`
:::steps {variant="cards" layout="grid" columns="2" numbered="false"}

### First

One.

### Second

Two.

:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('data-numbered="false"')
    expect(result.html).toContain('data-layout="grid"')
    expect(result.html).not.toContain('data-step-number')
  })

  it('falls back invalid card-step layout columns and numbered values', async () => {
    const result = await compileMarkdown(`
:::steps {variant="cards" layout="diagonal" columns="wide" numbered="maybe"}

### Install

Content.

:::
`)

    expect(hasWarning(result.warnings, 'Unsupported steps layout "diagonal"')).toBe(true)
    expect(hasWarning(result.warnings, 'Invalid steps columns "wide"')).toBe(true)
    expect(hasWarning(result.warnings, 'Invalid steps numbered value "maybe"')).toBe(true)
    expect(result.html).toContain('data-layout="stack"')
    expect(result.html).toContain('data-numbered="true"')
    expect(result.html).toContain('data-step-number="1"')
  })

  it('preserves nested callouts inside numbered card steps', async () => {
    const result = await compileMarkdown(`
:::steps {variant="cards" layout="stack"}

### Review

:::callout {variant="tip" title="Check"}
Nested callout.
:::

:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'steps')).toBe(1)
    expect(countDirective(result.html, 'callout')).toBe(1)
    expect(result.html).toContain('data-step-number="1"')
    expect(result.html).toContain('Nested callout.')
  })

  it('falls back unsupported steps variants and reports diagnostics', async () => {
    const result = await compileMarkdown(`
:::steps {variant="timeline"}

### Install

Content.

:::
`)

    expect(hasWarning(result.warnings, 'Unsupported steps variant "timeline"')).toBe(true)
    expect(result.html).not.toContain('data-variant="cards"')
    expect(result.html).toContain('data-step="1"')
  })

  it('renders callout with default variant and nested markdown', async () => {
    const result = await compileMarkdown(`
:::callout
Default note with **strong text** and [a link](https://example.com).
:::

After callout.
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'callout')).toBe(1)
    expect(result.html).toContain('data-variant="note"')
    expect(result.html).toContain('<strong>strong text</strong>')
    expect(result.html).toContain('href="https://example.com"')
    expect(result.html).toContain('<p>After callout.</p>')
    expect(result.html.indexOf('<p>After callout.</p>')).toBeGreaterThan(
      result.html.indexOf('data-directive="callout"'),
    )
  })

  it('renders callout variants and titles with stable semantic markers', async () => {
    const result = await compileMarkdown(`
:::callout {variant="info" title="Info Title"}
Info body.
:::

:::callout {variant="tip" title="Tip Title"}
Tip body.
:::

:::callout {variant="warning" title="Warning Title"}
Warning body.
:::

:::callout {variant="danger" title="Danger Title"}
Danger body.
:::

:::callout {variant="success" title="Success Title"}
Success body.
:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'callout')).toBe(5)

    for (const variant of ['info', 'tip', 'warning', 'danger', 'success'])
      expect(result.html).toContain(`data-variant="${variant}"`)

    expect(result.html).toContain('Info Title')
    expect(result.html).toContain('data-directive-title="callout"')
  })

  it('renders callout labels as preferred titles', async () => {
    const result = await compileMarkdown(`
:::callout[Heads up]{
  variant="info"
}
This is important.
:::
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'callout')).toBe(1)
    expect(result.html).toContain('Heads up')
    expect(result.html).toContain('data-variant="info"')
  })

  it('falls back invalid callout variants and reports diagnostics', async () => {
    const result = await compileMarkdown(`
:::callout {variant="weird" title="Fallback"}
Body.
:::
`)

    expect(countDirective(result.html, 'callout')).toBe(1)
    expect(result.html).toContain('data-variant="note"')
    expect(hasWarning(result.warnings, 'Unsupported callout variant "weird"')).toBe(true)
  })

  it('renders details with default and explicit titles plus nested markdown', async () => {
    const result = await compileMarkdown(`
:::details
Default title body with **markdown**.
:::

:::details {title="Advanced install notes"}
1. Install dependencies.
2. Run tests.

:::

After details.
`)

    expect(result.warnings).toEqual([])
    expect(countDirective(result.html, 'details')).toBe(2)
    expect(result.html).toContain('>Details</summary>')
    expect(result.html).toContain('>Advanced install notes</summary>')
    expect(result.html).toContain('<strong>markdown</strong>')
    expect(result.html).toContain('<ol>')
    expect(result.html).toContain('<p>After details.</p>')
  })

  it('renders details labels as summary text', async () => {
    const result = await compileMarkdown(`
:::details[Install from source]
Source notes.
:::
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('>Install from source</summary>')
  })

  it('reports malformed static directive attributes without crashing rendering', async () => {
    const result = await compileMarkdown(`
:::details {title="Broken"
Body still renders.
:::
`)

    expect(countDirective(result.html, 'details')).toBe(1)
    expect(result.html).toContain('Body still renders.')
    expect(hasWarning(result.warnings, 'Malformed directive attributes')).toBe(true)
  })

  it('renders section directives without swallowing unrelated markdown', async () => {
    const result = await compileMarkdown(`
Before section.

:::section
## Inside section

Section body.
:::endsection

After section.
`)

    expect(result.warnings).toEqual([])
    expect(countLayout(result.html, 'section')).toBe(1)
    expect(result.html).toContain('<p>Before section.</p>')
    expect(result.html).toContain('Inside section</h2>')
    expect(result.html).toContain('<p>After section.</p>')
    expect(result.html.indexOf('<p>After section.</p>')).toBeGreaterThan(
      result.html.indexOf('</section>'),
    )
  })

  it('groups 2-column and 3-column directives into stable cells', async () => {
    const result = await compileMarkdown(`
## Two Column Group

:::2col
### First
Alpha

### Second
Beta
:::endcol

## Three Column Group

:::3col
### One
First

### Two
Second

### Three
Third
:::endcol
`)

    expect(result.warnings).toEqual([])
    expect(countLayout(result.html, '2col')).toBe(1)
    expect(countLayout(result.html, '3col')).toBe(1)
    expect(countLayout(result.html, 'cell')).toBe(5)
    expect(result.html).toContain('max(12rem,calc((100%_-_2rem)/2))')
    expect(result.html).toContain('max(12rem,calc((100%_-_2*2rem)/3))')
    expect(result.html).toContain('data-vl-cell-heading-depth="3"')
  })

  it('preserves explicit cell directives inside grids', async () => {
    const result = await compileMarkdown(`
## Explicit Cells

:::2col
:::cell
### First explicit cell
Alpha
:::

:::cell
### Second explicit cell
Beta
:::
:::endcol
`)

    expect(result.warnings).toEqual([])
    expect(countLayout(result.html, '2col')).toBe(1)
    expect(countLayout(result.html, 'cell')).toBe(2)
    expect(result.html).not.toContain('<p>:::cell</p>')
    expect(result.html).toContain('First explicit cell</h3>')
    expect(result.html).toContain('Second explicit cell</h3>')
  })

  it('supports nested section and grid rendering', async () => {
    const result = await compileMarkdown(`
:::section
## Nested layout

:::2col
### Left
Left body.

### Right
Right body.
:::endcol

Section tail.
:::endsection
`)

    expect(result.warnings).toEqual([])
    expect(countLayout(result.html, 'section')).toBe(1)
    expect(countLayout(result.html, '2col')).toBe(1)
    expect(countLayout(result.html, 'cell')).toBe(2)
    expect(result.html.indexOf('data-vl-layout="2col"')).toBeGreaterThan(
      result.html.indexOf('data-vl-layout="section"'),
    )
    expect(result.html).toContain('<p>Section tail.</p>')
  })

  it('leaves unknown directives and normal markdown as markdown content', async () => {
    const result = await compileMarkdown(`
:::unknown

Regular **markdown** still works.

- one
- two
`)

    expect(hasWarning(result.warnings, 'Unknown directive "unknown"')).toBe(true)
    expect(result.html).toContain('<p>:::unknown</p>')
    expect(result.html).toContain('<strong>markdown</strong>')
    expect(result.html).toContain('<li>one</li>')
    expect(countLayout(result.html, 'section')).toBe(0)
  })

  it('auto-closes unterminated layout directives without crashing', async () => {
    const result = await compileMarkdown(`
## Unterminated Group

:::2col
### First
Alpha

### Second
Beta
`)

    expect(result.html).toContain('data-vl-layout="2col"')
    expect(countLayout(result.html, 'cell')).toBe(2)
    expect(result.html).toContain('<p>Beta</p>')
    expect(hasWarning(result.warnings, 'Auto-closing unclosed layout block: 2col')).toBe(true)
  })

  it('does not lift directive-looking text inside fenced code blocks', async () => {
    const result = await compileMarkdown(`
\`\`\`ts
const marker = ':::section'
console.log(marker)
\`\`\`
`)

    expect(result.warnings).toEqual([])
    expect(result.html).toContain(':::section')
    expect(result.html).toContain('md-code-enhanced')
    expect(countLayout(result.html, 'section')).toBe(0)
  })

  it('uses new code config over legacy code options when rendering fences', async () => {
    const result = await compileMarkdown(
      `
\`\`\`ts
const value = 1
\`\`\`
`,
      {
        code: {
          enhanced: true,
          langs: ['ts'],
          lineNumbers: true,
          shikiTheme: 'github-dark',
        },
        options: {
          enhancedCodeBlocks: false,
          lineNumbers: false,
          theme: 'github-light',
        },
      },
    )

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('md-code-enhanced')
    expect(result.html).toContain('md-line-number')
  })

  it('preserves section and column class overrides', async () => {
    const result = await compileMarkdown(
      `
:::section
## Styled

:::2col
### First
Alpha

### Second
Beta
:::endcol
:::endsection
`,
      {
        columnClassName: 'custom-column-class gap-10',
        sectionClassName: 'custom-section-class',
      },
    )

    expect(result.warnings).toEqual([])
    expect(result.html).toContain('custom-section-class')
    expect(result.html).toContain('custom-column-class')
    expect(result.html).toContain('gap-10')
  })

  it('provides basic registry-powered directive diagnostics', () => {
    const diagnostics = lintMarkdownDirectives(`
:::callout {variant="weird" unexpected="true"}
Body.

:::details {title="Broken"
Body.
:::

:::toc {depth="bad"}
:::

::button[Broken]{variant="banana" icon="bad/ref"}

::button[]{href="/settings" icon="@brand/github"}

::badge[Broken]{type="github" target="workflow" repo="valkyrianlabs/payload-markdown"}

::not-leaf[Broken]

:::steps {mode="bad" variant="timeline" layout="diagonal" columns="wide" numbered="maybe"}
### Step
Body.
:::

:::cards {columns="bad" gap="wide" theme="missing" cardTheme="ghost"}
:::card {title="Bad" bad="true" theme="missing"}
Body.
:::
:::

:::tabs {default="missing" theme="missing" tabTheme="ghost" extra="bad"}
:::tab {label="One" value="same" bad="true"}
One.
:::
:::tab {label="Two" value="same"}
Two.
:::
:::

:::tab {label="Standalone"}
Standalone.
:::

:::not-real

\`\`\`md
:::not-a-directive-in-code
\`\`\`
`)

    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      'Unknown attribute "unexpected" on "callout".',
      'Unsupported callout variant "weird". Falling back to "note".',
      'Malformed directive attributes: braces must be balanced.',
      'Invalid toc depth "bad". Falling back to "3".',
      'Invalid button variant "banana". Falling back to "primary".',
      'Directive "button" requires an href attribute.',
      'Malformed icon ref "bad/ref". Expected "@pack/name".',
      'Icon-only button requires an ariaLabel attribute.',
      'Directive "badge" requires workflow for type="github" target="workflow".',
      'Unknown directive "not-leaf".',
      'Unknown attribute "mode" on "steps".',
      'Unsupported steps variant "timeline". Falling back to "default".',
      'Unsupported steps layout "diagonal". Falling back to "stack".',
      'Invalid steps columns "wide". Falling back to "2".',
      'Invalid steps numbered value "maybe". Falling back to "true".',
      'Unknown attribute "gap" on "cards".',
      'Invalid cards columns "bad". Falling back to "3".',
      'Unknown cardTheme "ghost" on "cards". Falling back to "default".',
      'Unknown theme "missing" on "cards". Falling back to "default".',
      'Unknown attribute "bad" on "card".',
      'Unknown theme "missing" on "card". Falling back to "default".',
      'Unknown attribute "extra" on "tabs".',
      'Unknown tabTheme "ghost" on "tabs". Falling back to "default".',
      'Unknown theme "missing" on "tabs". Falling back to "default".',
      'Unknown attribute "bad" on "tab".',
      'Duplicate tab value "same" in "tabs".',
      'Invalid tabs default "missing". Falling back to the first tab.',
      'Directive "tab" is usually intended inside "tabs".',
      'Unknown directive "not-real".',
      'Unclosed directive "callout".',
    ])
  })
})
