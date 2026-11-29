import { describe, expect, it } from 'vitest'

import { compileMarkdown, renderMarkdownDocument } from '../src/core/renderMarkdown'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'
import { DOCS_DIAGNOSTIC_CODES } from '../src/directives/docs/model'
import { DOCS_TABLE_VECTOR_INPUTS } from '../src/directives/docs/vectorInputs'
import { BLOCKS_PARITY_CODES, BLOCKS_PARITY_VECTORS } from './blocks-vectors'
import { CODE_COMPANION_CODES, CODE_COMPANION_VECTORS } from './helpers/codeCompanionVectors'

/**
 * Editor/renderer parity (CORE-9).
 *
 * Contract: every renderer warning about directive syntax is also reported by
 * the editor linter. The editor may report more (for example "tab is usually
 * intended inside tabs"). Documented exceptions, which need data the editor
 * does not have, are excluded from these vectors:
 * - icon file resolution ("Unknown icon ...", icon pack config validation)
 *   happens on the server filesystem;
 * - code fence language / Shiki configuration diagnostics;
 * - `index-empty` (info): whether an `:::index` matches anything depends on
 *   every reference entry of the page, which the line-stream linter does not
 *   build (the renderer reports it).
 *
 * Inline directives: the linter runs the renderer's scanner, so codes,
 * messages and lines match; `:ref` targets are matched against the page's
 * entries before ids are made unique, so a `#id` that exists only as a
 * collision suffix (`#flags-a-1`) is the one gap.
 *
 * Message mapping: the renderer's "Auto-closing unclosed layout block: X" is
 * the editor's "Unclosed directive "X"." at the opening marker.
 *
 * Code fence meta (`unknown-code-meta`, `invalid-code-meta`) is a code
 * diagnostic the editor does report: each distinct message once per
 * document, at its first fence, as the renderer does. The renderer reports
 * it from the highlighter, after the directive diagnostics, so only the set
 * (not the order) is compared.
 */
function isCodeDiagnostic(warning: string): boolean {
  return /^(?:Code block language|Unknown Shiki|Failed to load the configured Shiki)/.test(warning)
}

/** Renderer diagnostics that need the whole page's entries (see the header). */
function isPageDiagnostic(warning: string): boolean {
  return warning.startsWith('Directive "index" matches no reference entries')
}

function toEditorMessage(rendererWarning: string): string {
  const autoClose = rendererWarning.match(/^Auto-closing unclosed layout block: (.+)$/)

  return autoClose ? `Unclosed directive "${autoClose[1]}".` : rendererWarning
}

export const PARITY_VECTORS: Record<string, string> = {
  badgeConstructorType: '::badge[x]{type="constructor"}',
  badgeHasOwnPropertyType: '::badge[x]{type="hasOwnProperty"}',
  badgePrototypeType: '::badge[x]{type="toString"}',
  bareWordsAfterMarker: ':::toc is generated from headings.\n\n## A',
  blockquoteDirective: '> :::callout\n> q\n> :::',
  calloutVariantAsTheme: ':::callout{theme="warning"}\nx\n:::',
  closerInsideCallout: ':::callout\nhi\n:::endcol\nafter',
  emphasisLedProse: '*:::toc* explains it\n\n## A',
  endWithoutSection: 'text\n\n:::end',
  footnoteDirective: 'Text[^1]\n\n[^1]: :::callout',
  fourColons: '::::callout\nhi\n::::',
  gridAutoClosedByHeading: '## H\n:::2col\n### A\na\n# Top\n:::endcol',
  gridsInSection: ':::section\n:::2col\n## A\n:::3col\n## B\n:::endsection',
  htmlInLabel: ':::callout[<b>x</b>]\nhi\n:::',
  inlineCodeLedProse: '`:::toc` links to the same IDs.\n\n## Placement',
  lazyBlockquoteCloser: ':::callout\n> quoted\n:::\nafter',
  lazyListDirective: '- item\n:::callout\nlazy\n:::',
  leafInList: '- ::button[Go]{href="/x"}',
  linkLedProse: '[:::toc](#x) explains it\n\n## A',
  listDirective: '- item\n\n  :::callout\n  inside list\n  :::',
  malformedLeaf: '::button[Go] trailing words',
  nestedCallouts: ':::callout\nouter\n:::callout\ninner\n:::\nback in outer\n:::',
  nestedFenceWithDirective: '````md\n```\n:::callout\n```\n````',
  strayCloser: 'text\n\n:::',
  strayEndcol: ':::endcol',
  tableDirective: '| a | b |\n| - | - |\n| :::callout | x |',
  tableRowCloser: ':::callout\n| a | b |\n| - | - |\n| 1 | 2 |\n:::\nafter',
  tabsDefaultUnicode: ':::tabs{default="日本"}\n:::tab[日本]\na\n:::\n:::tab[中文]\nb\n:::\n:::',
  tabsDefaultUnknown: ':::tabs{default="missing"}\n:::tab[日本]\na\n:::\n:::',
  tabsDuplicateValues: ':::tabs\n:::tab[A]{value="same"}\na\n:::\n:::tab[B]{value="same"}\nb\n:::\n:::',
  tocWithContent: '# A\n\n:::toc\nAuthored note.\n:::',
  unclosedToc: '# A\n\n:::toc\n\n## B\n\nText',
  unknownContainer: ':::not-real\nx\n:::',
  unknownLeaf: '::not-leaf[x]',
  unsafeCardHref: ':::card[Click]{href="javascript:alert(1)"}\nBody\n:::',
  // Reference tables (docs-table, entry).
  docsTableBadAttributes: '::docs-table{layout="grid" stack="x" expand="deep" bogus}\n| A | B |\n| - | - |\n| a | b |',
  docsTableBadBindings: '::docs-table{from="x" keep="y" omit="z" complete="maybe"}\n| A | fact |\n| - | - |\n| a | rel |',
  docsTableConflict: ':::docs-table\n\n| A | Default |\n| - | - |\n| a | 1 |\n\n:::entry[a]{default="2"}\nx\n:::\n\n:::',
  docsTableDuplicate: ':::docs-table\n\n| A | B |\n| - | - |\n| a | 1 |\n| a | 2 |\n\n:::entry[b]\nx\n:::\n\n:::entry[b]\ny\n:::\n\n:::',
  docsTableEmpty: ':::docs-table\n:::',
  docsTableInList: '- ::docs-table{kind="options"}\n- :::entry[x]',
  docsTableMultiple: ':::docs-table\n\n| A | B |\n| - | - |\n| a | b |\n\n| C | D |\n| - | - |\n| c | d |\n\n:::',
  docsTableNoTable: 'Intro.\n\n::docs-table{kind="options"}\n\nNot a table.',
  docsTableTextAfterLeaf: '::docs-table\nmore text\n\n| A | B |\n| - | - |\n| a | b |',
  docsTableUnclosed: ':::docs-table\n\n| A | B |\n| - | - |\n| a | b |',
  docsTableUnknownKindAndColumn: '::docs-table{kind="nope" columns="name,missing"}\n| A | B |\n| - | - |\n| a | b |',
  docsTableUnknownTheme: ':::docs-table{theme="loud"}\n\n:::entry[a]{theme="louder"}\nx\n:::\n\n:::',
  entryStandaloneWithChildren: ':::entry[parent]{fact="relative"}\nBody.\n\n:::entry[child]\nc\n:::\n\n:::',
  // tabs sync, related, index (dev/blocks-vectors.ts).
  ...BLOCKS_PARITY_VECTORS,
  // Code fences, usage synopses and exchanges (stable codes: CODE_COMPANION_CODES).
  ...CODE_COMPANION_VECTORS,
  // Inline directives (`:name[label]{…}`; more in dev/inline-roles.int.spec.ts).
  inlineBindings: 'Port :fact[1] and :fact[2]{id="relative" fild="x"} and :fact[]{id="config:x"}.',
  inlineMalformed: 'A :kbd[*x]* b, an :kbd[] and :since[1.0]{bogus}.\n\n| A |\n| - |\n| :kbd[x |',
  inlineRefs: ':ref[--mode] :ref[#nowhere]\n\n::docs-table[a]\n| Flag | Summary |\n| - | - |\n| `--mode` | A. |\n\n::docs-table[b]\n| Flag | Summary |\n| - | - |\n| `--mode` | B. |',
}

describe('tabs sync, related and index: editor and renderer agree on codes and lines', () => {
  const pick = (diagnostics: Array<{ code?: string; line?: number; message: string }>) =>
    diagnostics
      .filter((diagnostic) => diagnostic.code && (BLOCKS_PARITY_CODES as readonly string[]).includes(diagnostic.code))
      .map((diagnostic) => `${diagnostic.line}:${diagnostic.code}:${diagnostic.message}`)
      .sort()

  for (const [name, markdown] of Object.entries(BLOCKS_PARITY_VECTORS))
    it(`agrees on ${name}`, async () => {
      const rendered = await renderMarkdownDocument(markdown)

      expect(pick(lintMarkdownDirectives(markdown))).toEqual(pick(rendered.diagnostics))
    })

  it('reports every code somewhere in the vectors', () => {
    const seen = new Set(Object.values(BLOCKS_PARITY_VECTORS).flatMap((markdown) => lintMarkdownDirectives(markdown).map((diagnostic) => diagnostic.code)))

    for (const code of BLOCKS_PARITY_CODES) expect(seen, code).toContain(code)
  })
})

describe('code fences, usage and exchange: editor and renderer agree on codes and lines', () => {
  const pick = (diagnostics: Array<{ code?: string; line?: number; message: string; severity: string }>) =>
    diagnostics
      .filter((diagnostic) => diagnostic.code && (CODE_COMPANION_CODES as readonly string[]).includes(diagnostic.code))
      .map((diagnostic) => `${diagnostic.line}:${diagnostic.code}:${diagnostic.severity}:${diagnostic.message}`)
      .sort()
  const vectors = Object.entries(CODE_COMPANION_VECTORS)

  for (const [name, markdown] of vectors)
    it(`agrees on ${name}`, async () => {
      const rendered = await renderMarkdownDocument(markdown)

      expect(pick(lintMarkdownDirectives(markdown))).toEqual(pick(rendered.diagnostics))
      expect(pick(rendered.diagnostics).length, name).toBeGreaterThan(0)
    })

  it('reports every stable code somewhere in the vectors', () => {
    const seen = new Set(vectors.flatMap(([, markdown]) => lintMarkdownDirectives(markdown).map((entry) => entry.code)))

    for (const code of CODE_COMPANION_CODES) expect(seen, code).toContain(code)
  })
})

/** Reference-table diagnostics (stable codes, Appendix A.5) must match in code and line. */
function docsDiagnostics(diagnostics: Array<{ code?: string; line?: number; message: string }>) {
  return diagnostics
    .filter((diagnostic) => diagnostic.code && DOCS_DIAGNOSTIC_CODES.includes(diagnostic.code as never))
    .map((diagnostic) => `${diagnostic.line}:${diagnostic.code}:${diagnostic.message}`)
    .sort()
}

describe('reference tables: editor and renderer agree on codes and lines', () => {
  const inputs = [
    ...Object.entries(PARITY_VECTORS)
      .filter(([name]) => name.startsWith('docsTable') || name.startsWith('entry'))
      .map(([name, markdown]) => ({ name, config: undefined, markdown })),
    ...DOCS_TABLE_VECTOR_INPUTS,
  ]

  for (const { name, config, markdown } of inputs)
    it(`agrees on ${name}`, async () => {
      const rendered = await renderMarkdownDocument(markdown, config ?? {})
      const editor = lintMarkdownDirectives(markdown, config ?? {})

      expect(docsDiagnostics(editor)).toEqual(docsDiagnostics(rendered.diagnostics))
    })

  it('reports every stable code somewhere in the vectors', () => {
    const seen = new Set<string>()

    for (const { config, markdown } of inputs)
      for (const diagnostic of lintMarkdownDirectives(markdown, config ?? {})) if (diagnostic.code) seen.add(diagnostic.code)

    for (const code of DOCS_DIAGNOSTIC_CODES) expect(seen, code).toContain(code)
  })
})

describe('CORE-9: editor diagnostics cover renderer warnings', () => {
  for (const [name, markdown] of Object.entries(PARITY_VECTORS)) {
    it(`agrees on ${name}`, async () => {
      const rendered = await compileMarkdown(markdown)
      const editorMessages = lintMarkdownDirectives(markdown).map((diagnostic) => diagnostic.message)

      for (const warning of rendered.warnings.filter((entry) => !isCodeDiagnostic(entry) && !isPageDiagnostic(entry)))
        expect(editorMessages).toContain(toEditorMessage(warning))
    })
  }

  it('reports directive markers inside lists, blockquotes, tables and footnotes', async () => {
    const cases: Array<[string, string, string]> = [
      [PARITY_VECTORS.listDirective, ':::callout', 'list item'],
      [PARITY_VECTORS.blockquoteDirective, ':::callout', 'blockquote'],
      [PARITY_VECTORS.leafInList, '::button', 'list item'],
      [PARITY_VECTORS.tableDirective, ':::callout', 'table'],
      [PARITY_VECTORS.footnoteDirective, ':::callout', 'footnote'],
    ]

    for (const [markdown, marker, container] of cases) {
      const expected = `Directive marker "${marker}" inside a ${container} is not supported and is rendered as text. Directives must start at the beginning of a top-level line.`
      const rendered = await compileMarkdown(markdown)
      const editor = lintMarkdownDirectives(markdown)

      expect(rendered.warnings).toContain(expected)
      expect(editor.map((diagnostic) => diagnostic.message)).toContain(expected)

      const diagnostic = editor.find((entry) => entry.message === expected)
      expect(markdown.slice(diagnostic?.from, diagnostic?.from === undefined ? 0 : diagnostic.from + 2)).toBe('::')
    }
  })

  it('lifts container markers a table row or a lazy list/blockquote line swallowed', async () => {
    for (const name of ['lazyListDirective', 'lazyBlockquoteCloser', 'tableRowCloser'] as const) {
      const markdown = PARITY_VECTORS[name]
      const rendered = await renderMarkdownDocument(markdown)

      expect(rendered.diagnostics, name).toEqual([])
      expect(lintMarkdownDirectives(markdown), name).toEqual([])
      expect(rendered.html, name).toContain('data-directive="callout"')
      expect(rendered.html, name).not.toContain(':::')
    }
  })

  it('does not flag directive-looking text inside nested code fences', () => {
    expect(lintMarkdownDirectives(PARITY_VECTORS.nestedFenceWithDirective)).toEqual([])
  })

  it('emulates renderer layout compilation for stray closers and heading-closed grids', () => {
    expect(lintMarkdownDirectives(PARITY_VECTORS.strayCloser).map((entry) => entry.message)).toEqual([
      'Encountered ::: with no open layout block.',
    ])
    expect(lintMarkdownDirectives(PARITY_VECTORS.endWithoutSection).map((entry) => entry.message)).toEqual([
      'Encountered :::end or :::endsection with no open section.',
    ])
    expect(
      lintMarkdownDirectives(PARITY_VECTORS.gridAutoClosedByHeading).map((entry) => entry.message),
    ).toEqual(['Encountered :::endcol with no open grid.'])
  })

  it('reports diagnostics at the marker line', () => {
    const markdown = 'Intro\n\n:::callout{variant="weird"}\nBody\n:::'
    const [diagnostic] = lintMarkdownDirectives(markdown)

    expect(diagnostic.line).toBe(3)
    expect(markdown.slice(diagnostic.from, diagnostic.to)).toBe(':::callout{variant="weird"}')
  })

  it('computes offsets correctly for CRLF documents', () => {
    const markdown = 'Intro\r\n\r\n:::callout{variant="weird"}\r\nBody\r\n:::'
    const [diagnostic] = lintMarkdownDirectives(markdown)

    expect(markdown.slice(diagnostic.from, diagnostic.to)).toBe(':::callout{variant="weird"}')
  })
})
