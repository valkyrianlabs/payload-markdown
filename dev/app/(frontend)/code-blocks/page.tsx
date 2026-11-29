import { MarkdownRenderer } from '@valkyrianlabs/payload-markdown/server'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Fence meta, `::usage` and `:::exchange`: the content of dev/demos/code-blocks.md
 * (also seeded as a demo post and pinned by the golden corpus), and the same
 * exchange in a narrow container for the stacked layout. The e2e suite
 * (dev/e2e.spec.ts) drives this page.
 */

const SHOWCASE = fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../demos/code-blocks.md'),
  'utf8',
)

const NARROW = SHOWCASE.slice(SHOWCASE.indexOf(':::exchange'))

export default function CodeBlocks() {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-16 px-4 py-12 sm:px-6">
      <section data-testid="code-showcase">
        <MarkdownRenderer markdown={SHOWCASE} variant="docs" />
      </section>

      <section data-testid="code-narrow" style={{ maxWidth: 360 }}>
        <MarkdownRenderer markdown={NARROW} variant="docs" />
      </section>
    </main>
  )
}
