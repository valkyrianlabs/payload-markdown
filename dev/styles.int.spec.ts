import fs from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * The renderer stylesheet is imported by apps whose own PostCSS pipeline then processes it.
 * Tailwind 3's plugin treats a literal `@layer base | components | utilities` as its own directive
 * and fails the build when the file has no matching `@tailwind` directive ("`@layer base` is used
 * but no matching `@tailwind base` directive is present"), which broke every Tailwind 3 app on
 * 1.9.1 and 1.9.2. The stylesheet needs the `base` layer (to out-rank Tailwind 4's preflight
 * `[hidden]` rule), so it spells the name with a CSS escape that Tailwind 3 does not match and
 * browsers read as the same identifier.
 */
describe('renderer stylesheet', () => {
  const files = ['src/components/MarkdownRenderer/index.css', 'src/components/MarkdownRenderer/index.scss']

  it.each(files)('%s has no literal Tailwind 3 layer directive', (file) => {
    const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

    expect(css.match(/@layer\s+(?:base|components|utilities)\s*[{,;]/g)).toBeNull()
  })

  it('still puts the no-script and print overrides in the base layer, escaped', () => {
    const css = fs.readFileSync(files[0], 'utf8')

    expect(css.match(/@layer bas\\65 \{/g)).toHaveLength(2)
  })
})
