#!/usr/bin/env node
/**
 * Writes the generated directive spec and the docs-table vectors (run after
 * the TypeScript build):
 *
 *   node scripts/generate-directive-spec.mjs            -> dist/directive-spec.json, dist/docs-table-vectors.json
 *   node scripts/generate-directive-spec.mjs --skills   -> also the skill reference copies of the spec
 *
 * The skill copies are committed; dev/spec.int.spec.ts fails when they are
 * stale (regenerate with `pnpm generate:spec`).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { getDirectiveSpec } = await import(
  pathToFileURL(path.join(root, 'dist/directives/spec.js')).href
)

const SKILL_SPEC_PATHS = [
  'skills/payload-markdown/claude/reference/directive-spec.json',
  'skills/payload-markdown/codex/reference/directive-spec.json',
]

const { buildDocsTableVectors } = await import(
  pathToFileURL(path.join(root, 'dist/directives/docs/vectors.js')).href
)

const json = `${JSON.stringify(getDirectiveSpec(), null, 2)}\n`
const vectors = `${JSON.stringify(await buildDocsTableVectors(), null, 2)}\n`
const targets = [
  ['dist/directive-spec.json', json],
  ['dist/docs-table-vectors.json', vectors],
  ...(process.argv.includes('--skills') ? SKILL_SPEC_PATHS.map((target) => [target, json]) : []),
]

for (const [target, content] of targets) {
  const file = path.join(root, target)

  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === content) continue

  fs.writeFileSync(file, content)
  console.log(`wrote ${target}`)
}
