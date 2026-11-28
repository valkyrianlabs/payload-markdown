#!/usr/bin/env node
/**
 * Compiles src/components/MarkdownRenderer/index.scss to the index.css next
 * to it (the stylesheet the package ships as ./styles.css). Both files are
 * committed: edit the SCSS, then run
 *
 *   pnpm build:styles          # write index.css
 *   pnpm build:styles --check  # fail when index.css is out of date
 *
 * Sass is not a dependency of this package; the copy Next.js resolves in the
 * dev workspace is used (expanded output, no source map).
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'src/components/MarkdownRenderer/index.scss')
const target = path.join(root, 'src/components/MarkdownRenderer/index.css')

export function loadSass() {
  const require = createRequire(import.meta.url)
  const next = path.dirname(require.resolve('next/package.json'))

  return require(require.resolve('sass', { paths: [next] }))
}

export function compileStyles(sass = loadSass()) {
  return `${sass.compile(source, { sourceMap: false, style: 'expanded' }).css}\n`
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const css = compileStyles()

  if (process.argv.includes('--check')) {
    if (fs.readFileSync(target, 'utf8') !== css) {
      console.error('index.css is out of date: run `pnpm build:styles`.')
      process.exit(1)
    }
  } else fs.writeFileSync(target, css)
}
