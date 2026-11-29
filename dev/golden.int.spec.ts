import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { MARKDOWN_GUIDE_EXAMPLES } from '../src/agent/guide'
import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { getDirectiveCloseLabels } from '../src/directives/closeLabels'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'
import { buildDocsTableVectors } from '../src/directives/docs/vectors'
import { layoutDirectiveRegistry } from '../src/directives/registry'
import { getDirectiveSpec } from '../src/directives/spec'
import {
  getDirectiveAttributeCompletionOptions,
  getDirectiveCompletionOptions,
  getDirectiveThemeValueCompletionOptions,
  getInlineRoleCompletionOptions,
} from '../src/editor/directives/completions'
import { renderMarkdown } from '../src/render/renderMarkdown'
import { GOLDEN_EDITOR_CONFIG, GOLDEN_LINT_OPTIONS, GOLDEN_RENDER_CONFIG } from './golden/config'
import { GOLDEN_VECTORS } from './golden/vectors'

/**
 * Golden corpus (render and editor output pinned byte for byte).
 *
 * For every input below the test pins what `renderMarkdownDocument` returns
 * (html, headings, links, text, diagnostics, errors, warnings) under the
 * default config (and, for the stress files and vectors, under
 * `GOLDEN_RENDER_CONFIG`), what the editor linter and close-label pass return, plus `getDirectiveSpec()` and the editor
 * completion tables. The snapshots in dev/golden/snapshots/ were generated
 * from payload-markdown 1.8.1 before the directive registry refactor; any
 * difference is a rendering change and must be deliberate.
 *
 * Snapshots are never written on mismatch. To accept a deliberate change:
 *
 *   PMD_GOLDEN_UPDATE=1 pnpm test:int dev/golden.int.spec.ts
 *
 * and review the snapshot diff before committing it. A change to a corpus
 * file (docs/, dev/demos/, the guide examples) needs the same update.
 */
const UPDATE = process.env.PMD_GOLDEN_UPDATE === '1'
const ROOT = path.resolve(import.meta.dirname, '..')
const SNAPSHOT_DIR = path.join(ROOT, 'dev/golden/snapshots')

type CorpusEntry = { markdown: string; source: string }

function listMarkdownFiles(directory: string): string[] {
  const absolute = path.join(ROOT, directory)
  if (!fs.existsSync(absolute)) return []

  return fs
    .readdirSync(absolute, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => path.relative(ROOT, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort()
}

/** Markdown template literals (`const name = \`…\``) of a dev fixture page. */
function extractTemplateLiterals(file: string): CorpusEntry[] {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8')
  const entries: CorpusEntry[] = []

  for (const match of source.matchAll(/^const (\w+) = `((?:\\[\s\S]|[^`\\])*)`/gm)) {
    if (match[2].includes('${')) throw new Error(`${file}: ${match[1]} interpolates; extend the extractor`)

    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    entries.push({ markdown: new Function(`return \`${match[2]}\``)() as string, source: `${file}#${match[1]}` })
  }

  return entries
}

function collectCorpus(): CorpusEntry[] {
  const files = [
    ...listMarkdownFiles('docs'),
    ...listMarkdownFiles('dev/demos'),
    ...listMarkdownFiles('dev/golden'),
  ]

  return [
    ...files.map((source) => ({ markdown: fs.readFileSync(path.join(ROOT, source), 'utf8'), source })),
    ...extractTemplateLiterals('dev/app/(frontend)/directive-regression/page.tsx'),
    ...extractTemplateLiterals('dev/app/(frontend)/ui-fixtures/page.tsx'),
    ...MARKDOWN_GUIDE_EXAMPLES.map((example, index) => ({
      markdown: example.markdown,
      source: `MARKDOWN_GUIDE_EXAMPLES[${index}] ${example.title.replace(/\s*\(.*$/, '')}`,
    })),
  ]
}

function snapshotName(source: string): string {
  return source.replace(/[^\w.-]+/g, '__')
}

function serialize(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

async function renderEntry(markdown: string, config?: typeof GOLDEN_RENDER_CONFIG) {
  const { diagnostics, entries, errors, headings, html, links, text, warnings } = await renderMarkdownDocument(
    markdown,
    config,
  )

  // `entries` (reference rows) is pinned only where there are some, so the
  // snapshots of documents without docs-table/entry keep their 1.8.1 shape.
  return { diagnostics, ...(entries.length > 0 ? { entries } : {}), errors, headings, html, links, text, warnings }
}

/** Inputs also rendered and linted under the golden config (the stress files and vectors). */
function isConfiguredSource(source: string): boolean {
  return source.startsWith('dev/golden/')
}

async function captureEntry(markdown: string, configured = true) {
  return {
    default: {
      closeLabels: getDirectiveCloseLabels(markdown),
      lint: lintMarkdownDirectives(markdown),
      render: await renderEntry(markdown),
    },
    ...(configured
      ? {
          configured: {
            lint: lintMarkdownDirectives(markdown, GOLDEN_LINT_OPTIONS),
            render: await renderEntry(markdown, GOLDEN_RENDER_CONFIG),
          },
        }
      : {}),
  }
}

function captureEditorTables() {
  const describeCompletion = (option: { detail?: string; info?: unknown; label: string; type?: string }) => ({
    type: option.type,
    detail: option.detail,
    info: typeof option.info === 'string' ? option.info : undefined,
    label: option.label,
  })
  const names = layoutDirectiveRegistry.all.map((definition) => definition.name)
  const valueAttributes = (name: string) => [
    ...new Set([
      'icon',
      'iconPalette',
      'palette',
      'theme',
      ...(layoutDirectiveRegistry.get(name)?.allowedAttributes ?? []),
    ]),
  ]

  return {
    attributes: Object.fromEntries(
      names.map((name) => [name, getDirectiveAttributeCompletionOptions(name).map(describeCompletion)]),
    ),
    directives: getDirectiveCompletionOptions().map(describeCompletion),
    inlineRoles: getInlineRoleCompletionOptions().map(describeCompletion),
    leafDirectiveNames: [...layoutDirectiveRegistry.leafDirectiveNames],
    values: Object.fromEntries(
      names.map((name) => [
        name,
        Object.fromEntries(
          valueAttributes(name).map((attribute) => [
            attribute,
            {
              configured: getDirectiveThemeValueCompletionOptions(name, attribute, GOLDEN_EDITOR_CONFIG).map(
                describeCompletion,
              ),
              default: getDirectiveThemeValueCompletionOptions(name, attribute).map(describeCompletion),
            },
          ]),
        ),
      ]),
    ),
  }
}

const written = new Set<string>()

function expectSnapshot(name: string, value: unknown) {
  expectSnapshotText(name, serialize(value))
}

function expectSnapshotText(name: string, actual: string) {
  const file = path.join(SNAPSHOT_DIR, name)

  written.add(name)

  if (UPDATE) {
    fs.mkdirSync(SNAPSHOT_DIR, { recursive: true })
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== actual) fs.writeFileSync(file, actual)
    return
  }

  if (!fs.existsSync(file))
    throw new Error(`Missing golden snapshot ${name}. Generate it with PMD_GOLDEN_UPDATE=1 (see dev/golden.int.spec.ts).`)

  const expected = fs.readFileSync(file, 'utf8')

  // Compare parsed first for a readable diff, then the bytes.
  if (name.endsWith('.json'))
    expect(JSON.parse(actual), `golden snapshot ${name}`).toStrictEqual(JSON.parse(expected))
  expect(actual, `golden snapshot ${name} (bytes)`).toBe(expected)
}

/**
 * Pins one corpus entry: the HTML of each render goes to its own `.html`
 * file (line-oriented diffs), everything else to `.json`.
 */
async function expectEntrySnapshot(entry: CorpusEntry) {
  const base = snapshotName(entry.source)
  const captured = await captureEntry(entry.markdown, isConfiguredSource(entry.source))
  const { html: defaultHtml, ...defaultRender } = captured.default.render

  expectSnapshotText(`${base}.html`, defaultHtml)

  if (captured.configured) {
    const { html: configuredHtml, ...configuredRender } = captured.configured.render

    expectSnapshotText(`${base}.configured.html`, configuredHtml)
    expectSnapshot(`${base}.json`, {
      configured: { ...captured.configured, render: configuredRender },
      default: { ...captured.default, render: defaultRender },
      source: entry.source,
    })
    return
  }

  expectSnapshot(`${base}.json`, { default: { ...captured.default, render: defaultRender }, source: entry.source })
}

const corpus = collectCorpus()

describe('golden corpus', () => {
  it('collects the expected inputs', () => {
    const sources = corpus.map((entry) => entry.source)

    expect(new Set(sources.map(snapshotName)).size).toBe(sources.length)
    expect(sources.filter((source) => source.startsWith('docs/')).length).toBeGreaterThan(30)
    expect(sources.filter((source) => source.startsWith('dev/demos/')).length).toBeGreaterThan(5)
    // Four stress files from 1.8.1, plus the reference-docs inputs (docs-table, entry).
    expect(sources.filter((source) => source.startsWith('dev/golden/')).length).toBe(7)
    expect(sources.filter((source) => source.includes('#')).length).toBe(4)
    expect(sources.filter((source) => source.startsWith('MARKDOWN_GUIDE_EXAMPLES')).length).toBe(
      MARKDOWN_GUIDE_EXAMPLES.length,
    )
  })

  it('renders deterministically', async () => {
    for (const entry of corpus.filter((item) => item.source.startsWith('dev/golden/'))) {
      const first = serialize(await captureEntry(entry.markdown))
      const second = serialize(await captureEntry(entry.markdown))

      expect(second, entry.source).toBe(first)
    }
  })

  for (const entry of corpus)
    it(`pins ${entry.source}`, async () => {
      await expectEntrySnapshot(entry)
    })

  it('pins the small vectors', async () => {
    const vectors: Record<string, unknown> = {}

    for (const [name, markdown] of Object.entries(GOLDEN_VECTORS)) vectors[name] = await captureEntry(markdown)

    expectSnapshot('vectors.json', vectors)
  })

  it('renders the same through renderMarkdown (settings: false)', async () => {
    for (const entry of corpus.filter((item) => item.source.startsWith('dev/golden/'))) {
      const viaApi = await renderMarkdown(entry.markdown, { ...GOLDEN_RENDER_CONFIG, settings: false })
      const viaDocument = await renderMarkdownDocument(entry.markdown, GOLDEN_RENDER_CONFIG)

      expect(serialize(viaApi), entry.source).toBe(serialize(viaDocument))
    }
  })

  it('pins getDirectiveSpec()', () => {
    expectSnapshot('directive-spec.json', getDirectiveSpec())
  })

  it('pins the docs-table vectors', async () => {
    expectSnapshot('docs-table-vectors.json', await buildDocsTableVectors())
  })

  it('pins the editor completion tables', () => {
    expectSnapshot('editor-completions.json', captureEditorTables())
  })

  it('has no stale snapshots', () => {
    const present = fs.existsSync(SNAPSHOT_DIR) ? fs.readdirSync(SNAPSHOT_DIR) : []
    const stale = present.filter((name) => !written.has(name))

    if (UPDATE) for (const name of stale) fs.rmSync(path.join(SNAPSHOT_DIR, name))
    else expect(stale).toEqual([])
  })
})
