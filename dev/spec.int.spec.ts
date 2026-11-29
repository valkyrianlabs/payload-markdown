import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import type { DocsTableVectors } from '../src/directives/docs/vectors'

import { compileMarkdown, renderMarkdownDocument } from '../src/core/renderMarkdown'
import { buildDocsTableVectors } from '../src/directives/docs/vectors'
import { layoutDirectiveRegistry } from '../src/directives/registry'
import { resolveShieldsBadge, SHIELDS_BADGE_TARGETS } from '../src/directives/shields'
import { getDirectiveSpec } from '../src/directives/spec'
import { CODE_COMPANION_CODES, CODE_COMPANION_VECTORS } from './helpers/codeCompanionVectors'

const SKILL_SPEC_PATHS = [
  'skills/payload-markdown/claude/reference/directive-spec.json',
  'skills/payload-markdown/codex/reference/directive-spec.json',
]
const CHECKER_PATHS = [
  'skills/payload-markdown/claude/scripts/check_payload_markdown_doc.py',
  'skills/payload-markdown/codex/scripts/check_payload_markdown_doc.py',
]

const specJson = `${JSON.stringify(getDirectiveSpec(), null, 2)}\n`

describe('generated directive spec', () => {
  it('matches the committed skill copies (regenerate with `pnpm generate:spec`)', () => {
    for (const file of SKILL_SPEC_PATHS) expect({ file, json: fs.readFileSync(file, 'utf8') }).toEqual({ file, json: specJson })
  })

  it.skipIf(!fs.existsSync('dist/directive-spec.json'))('matches the built dist/directive-spec.json', () => {
    expect(fs.readFileSync('dist/directive-spec.json', 'utf8')).toBe(specJson)
  })

  it.skipIf(!fs.existsSync('dist/docs-table-vectors.json'))('matches the built dist/docs-table-vectors.json', async () => {
    const { buildDocsTableVectors } = await import('../src/directives/docs/vectors')

    expect(fs.readFileSync('dist/docs-table-vectors.json', 'utf8')).toBe(
      `${JSON.stringify(await buildDocsTableVectors(), null, 2)}\n`,
    )
  })

  it('describes every registry directive, attribute and close marker', () => {
    const spec = getDirectiveSpec()

    expect(spec.specVersion).toBe(1)
    expect(spec.directives.map((directive) => directive.name)).toEqual(
      layoutDirectiveRegistry.all.map((definition) => definition.name),
    )
    // A directive with both forms is listed once, as its container form, with `forms` and `leaf`.
    expect(
      spec.directives
        .filter((directive) => directive.kind === 'leaf' || directive.forms?.includes('leaf'))
        .map((d) => d.name),
    ).toEqual(layoutDirectiveRegistry.leafDirectiveNames)
    expect(spec.directives.find((directive) => directive.name === 'docs-table')).toMatchObject({
      forms: ['container', 'leaf'],
      kind: 'container',
      leaf: { open: '::docs-table', wraps: 'table' },
      open: ':::docs-table',
    })
    expect(spec.closeMarkers.map((marker) => marker.marker).sort()).toEqual([
      ':::',
      ':::end',
      ':::endcol',
      ':::endsection',
    ])

    for (const definition of layoutDirectiveRegistry.all) {
      const directive = spec.directives.find((entry) => entry.name === definition.name)

      expect(directive?.attributes.map((attribute) => attribute.name)).toEqual(
        [...(definition.allowedAttributes ?? [])].sort(),
      )

      for (const attribute of directive?.attributes ?? []) {
        if (attribute.type === 'enum') expect(attribute.values?.length).toBeGreaterThan(0)
        if (attribute.themeGroup) expect(spec.themes[attribute.themeGroup]).toBeDefined()
      }
    }

    const callout = spec.directives.find((directive) => directive.name === 'callout')
    const card = spec.directives.find((directive) => directive.name === 'card')

    expect(callout?.attributes.find((attribute) => attribute.name === 'variant')).toMatchObject({
      type: 'enum',
      values: ['note', 'info', 'tip', 'warning', 'danger', 'success'],
    })
    expect(card?.attributes.find((attribute) => attribute.name === 'href')?.type).toBe('url')
    expect(card?.attributes.find((attribute) => attribute.name === 'newTab')?.type).toBe('boolean')
    expect(spec.directives.find((directive) => directive.name === '2col')?.closeMarkers).toEqual([
      ':::',
      ':::endcol',
    ])
  })

  it('publishes badge targets that the resolvers actually accept', () => {
    const spec = getDirectiveSpec()
    const requiredValues: Record<string, string> = {
      color: 'blue',
      label: 'l',
      message: 'm',
      package: 'pkg',
      repo: 'o/r',
      workflow: 'ci.yml',
    }

    expect(Object.keys(SHIELDS_BADGE_TARGETS).sort()).toEqual([...spec.badges.types].sort())

    for (const type of spec.badges.types) {
      const base = Object.fromEntries(
        spec.badges.requiredAttributes[type].map((name) => [name, requiredValues[name] ?? '']),
      )

      for (const target of spec.badges.targets[type])
        expect({
          type,
          target,
          warnings: resolveShieldsBadge({
            ...base,
            ...(target === 'workflow' ? { workflow: requiredValues.workflow } : {}),
            type,
            target,
          }).warnings,
        }).toEqual({
          type,
          target,
          warnings: [],
        })

      if (type !== 'static')
        // apt shares the debian resolver (and its message).
        expect(resolveShieldsBadge({ ...base, type, target: 'nope' }).warnings).toEqual([
          expect.stringContaining('Unsupported badge target "nope"'),
        ])
    }
  })
})

const python = spawnSync('python3', ['--version']).status === 0

type Vector = { expect: string[]; markdown: string; name: string }

const VECTORS: Vector[] = [
  { name: 'clean', expect: [], markdown: '# T\n\n:::callout{variant="tip"}\nBody\n:::\n' },
  {
    name: 'unbraced-key-value',
    expect: [],
    markdown: '# T\n\n:::callout variant="tip"\nBody\n:::\n',
  },
  {
    name: 'bare-words',
    expect: ['unexpected text after :::callout', 'closing marker ::: has no open directive'],
    markdown: '# T\n\n:::callout Remember this\nBody\n:::\n',
  },
  {
    name: 'list-item',
    expect: ['directive marker :::callout inside a list item'],
    markdown: '# T\n\n- :::callout\n',
  },
  {
    name: 'blockquote',
    expect: ['directive marker :::callout inside a blockquote'],
    markdown: '# T\n\n> :::callout\n',
  },
  {
    name: 'stray-endcol',
    expect: ['closing marker :::endcol has no open directive'],
    markdown: '# T\n\n:::endcol\n',
  },
  { name: 'unclosed', expect: ['unclosed directive :::section'], markdown: '# T\n\n:::section\nBody\n' },
  {
    name: 'bad-enum',
    expect: ['unsupported variant value for callout: weird'],
    markdown: '# T\n\n:::callout{variant="weird"}\nBody\n:::\n',
  },
  {
    name: 'unknown-attribute',
    expect: ['unknown attribute on card: titel'],
    markdown: '# T\n\n:::card{titel="x"}\nBody\n:::\n',
  },
  {
    name: 'unknown-directive',
    expect: [
      'unsupported Payload Markdown directive: mermaid',
      'closing marker ::: has no open directive',
    ],
    markdown: '# T\n\n:::mermaid\nx\n:::\n',
  },
]

function runChecker(script: string, files: string[], extra: string[] = []) {
  const result = spawnSync('python3', [script, ...extra, ...files], { encoding: 'utf8' })

  return { lines: result.stdout.split('\n').filter(Boolean), status: result.status }
}

describe.skipIf(!python)('Python doc checker', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmd-checker-'))
  const files = Object.fromEntries(
    VECTORS.map((vector) => {
      const file = path.join(dir, `${vector.name}.md`)
      fs.writeFileSync(file, vector.markdown)

      return [vector.name, file]
    }),
  )

  it('keeps the claude and codex copies identical', () => {
    expect(fs.readFileSync(CHECKER_PATHS[0], 'utf8')).toBe(fs.readFileSync(CHECKER_PATHS[1], 'utf8'))
  })

  for (const script of CHECKER_PATHS)
    it(`flags the vectors with the spec (${script.split('/')[2]})`, () => {
      for (const vector of VECTORS) {
        const { lines, status } = runChecker(script, [files[vector.name]])

        expect({ name: vector.name, status }).toEqual({ name: vector.name, status: vector.expect.length ? 1 : 0 })
        expect({ name: vector.name, count: lines.length }).toEqual({
          name: vector.name,
          count: vector.expect.length,
        })
        for (const expected of vector.expect)
          expect({ name: vector.name, lines }).toEqual({
            name: vector.name,
            lines: expect.arrayContaining([expect.stringContaining(expected)]),
          })
      }
    })

  it('agrees with the renderer on which vectors have problems', async () => {
    for (const vector of VECTORS) {
      const { warnings } = await compileMarkdown(vector.markdown)

      expect({ name: vector.name, renderer: warnings.length > 0 }).toEqual({
        name: vector.name,
        renderer: vector.expect.length > 0,
      })
    }
  })

  it('falls back to its embedded tables when the spec is missing', () => {
    const scriptDir = path.join(dir, 'scripts')
    fs.mkdirSync(scriptDir, { recursive: true })
    const script = path.join(scriptDir, 'check_payload_markdown_doc.py')
    fs.copyFileSync(CHECKER_PATHS[0], script)

    expect(runChecker(script, [files.clean]).status).toBe(0)
    expect(runChecker(script, [files['bare-words']]).lines.join('\n')).toContain('unexpected text')
    expect(runChecker(script, [files.unclosed]).lines.join('\n')).toContain('unclosed directive')
    expect(runChecker(script, [files['unknown-directive']]).lines.join('\n')).toContain('mermaid')
    // Enum and attribute checks need the spec.
    expect(runChecker(script, [files['bad-enum']]).status).toBe(0)
    expect(runChecker(script, [files['bad-enum']], ['--spec', SKILL_SPEC_PATHS[0]]).status).toBe(1)
  })

  /**
   * Parity with the renderer (invariant 9): the checker runs on every input
   * of the shared docs-table vectors (dist/docs-table-vectors.json, the file
   * the native pmdocs tool is tested against too). For the codes the checker
   * implements, it must report exactly what the renderer reports, on the
   * same lines; on inputs the renderer finds clean it must report nothing.
   * Row-level codes (joins, duplicates, columns, keys, depth) need the table
   * model and are left to the renderer.
   */
  const CHECKER_CODES = new Set([
    // Inline directives (line-decidable; a label that continues on the next line is skipped).
    'blank-fact',
    'docs-table-multiple-tables',
    'docs-table-no-table',
    'empty-inline-label',
    'entry-outside-table-with-children',
    'invalid-binding',
    'invalid-id',
    'malformed-inline-directive',
    'nested-directive-marker',
    'stray-directive-close',
    'unclosed-directive',
    'unknown-inline-attribute',
    'unknown-kind',
  ])

  it('agrees with the renderer on every docs-table vector', async () => {
    const vectors: DocsTableVectors = fs.existsSync('dist/docs-table-vectors.json')
      ? JSON.parse(fs.readFileSync('dist/docs-table-vectors.json', 'utf8'))
      : await buildDocsTableVectors()
    const vectorDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmd-vectors-'))

    expect(vectors.vectors.length).toBeGreaterThan(30)

    for (const vector of vectors.vectors) {
      const file = path.join(vectorDir, `${vector.name}.md`)
      const spec = path.join(vectorDir, `${vector.name}.spec.json`)

      fs.writeFileSync(file, vector.markdown)
      // A vector with site settings is checked against the site's spec (its kinds and presets).
      fs.writeFileSync(spec, JSON.stringify(getDirectiveSpec(vector.config ?? {})))

      for (const script of CHECKER_PATHS) {
        const result = spawnSync('python3', [script, '--spec', spec, '--json', '--fragment', file], { encoding: 'utf8' })
        const findings = JSON.parse(result.stdout || '[]') as Array<{ code: null | string; line: number; message: string }>
        const checker = findings
          .filter((finding) => finding.code && CHECKER_CODES.has(finding.code))
          .map((finding) => `${finding.line}:${finding.code}`)
          .sort()
        const renderer = vector.diagnostics
          .filter((diagnostic) => diagnostic.code && CHECKER_CODES.has(diagnostic.code))
          .map((diagnostic) => `${diagnostic.line}:${diagnostic.code}`)
          .sort()

        expect({ name: vector.name, script, stderr: result.stderr }).toEqual({ name: vector.name, script, stderr: '' })
        expect({ name: vector.name, checker }).toEqual({ name: vector.name, checker: renderer })
        if (vector.diagnostics.length === 0)
          expect({ name: vector.name, findings: findings.map((finding) => finding.message) }).toEqual({ name: vector.name, findings: [] })
      }
    }
  })

  /**
   * Code fence meta, usage synopses and exchanges (agent code, Phase 2): the
   * checker reports the renderer's codes on the same lines with the same
   * messages, and info findings (unknown-code-meta) never fail the check.
   */
  const COMPANION_CODES = new Set<string>(CODE_COMPANION_CODES)
  // invalid-id keeps the checker's own wording (shared with docs-table and entry): line and code only.
  const companionKey = ({ code, line, message, severity }: { code?: null | string; line?: number; message: string; severity: string }) =>
    code === 'invalid-id' ? `${line}:${code}:${severity}` : `${line}:${code}:${severity}:${message}`

  it('agrees with the renderer on code fence, usage and exchange vectors', async () => {
    const vectorDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmd-companions-'))
    const spec = path.join(vectorDir, 'spec.json')
    const extra: Record<string, string> = {
      cleanCompanions:
        '::usage[orbit push [--force]]\n\n```usage\norbit pull\n```\n\n:::exchange\n\n```text title="GET /x"\na\n```\n\n```json title="200 OK"\n{}\n```\n\n:::\n\n```ts title="a.ts" {1} ins={2} del={3} wrap nolines\nx\n```',
      nestedFenceMeta: '````md\n```ts bogus {x}\n```\n````',
    }

    fs.writeFileSync(spec, JSON.stringify(getDirectiveSpec()))

    const vectors = [
      ...Object.entries(CODE_COMPANION_VECTORS),
      ...Object.entries(extra),
    ]

    for (const [name, markdown] of vectors) {
      const file = path.join(vectorDir, `${name}.md`)
      fs.writeFileSync(file, markdown)

      const { diagnostics } = await renderMarkdownDocument(markdown)
      const renderer = diagnostics
        .filter((diagnostic) => diagnostic.code && COMPANION_CODES.has(diagnostic.code))
        .map((diagnostic) => companionKey(diagnostic))
        .sort()

      for (const script of CHECKER_PATHS) {
        const result = spawnSync('python3', [script, '--spec', spec, '--json', '--fragment', file], { encoding: 'utf8' })
        const findings = JSON.parse(result.stdout || '[]') as Array<{ code: null | string; line: number; message: string; severity: string }>
        const checker = findings
          .filter((finding) => finding.code && COMPANION_CODES.has(finding.code))
          .map((finding) => companionKey(finding))
          .sort()

        expect({ name, script, stderr: result.stderr }).toEqual({ name, script, stderr: '' })
        expect({ name, checker }).toEqual({ name, checker: renderer })
        expect({ name, status: result.status }).toEqual({
          name,
          status: findings.some((finding) => finding.severity !== 'info') ? 1 : 0,
        })
      }
    }

    expect(vectors.length).toBeGreaterThan(8)
  })

  it('reports nothing for the repository docs and skill examples', () => {
    const docs = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const entryPath = path.join(dir, entry.name)
        if (entry.isDirectory()) return docs(entryPath)
        return entry.name.endsWith('.md') ? [entryPath] : []
      })

    const result = runChecker(CHECKER_PATHS[0], [
      ...docs('docs'),
      ...docs('skills/payload-markdown/claude/examples'),
    ])

    expect(result).toEqual({ lines: [], status: 0 })
  })
})
