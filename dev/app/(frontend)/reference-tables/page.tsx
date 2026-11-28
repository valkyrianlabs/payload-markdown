import { MarkdownRenderer } from '@valkyrianlabs/payload-markdown/server'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Reference-table showcase (docs-table and entry): the content of
 * dev/demos/reference-tables.md (also seeded as a demo post and pinned by the
 * golden corpus), a narrow container for the stacked layout, and a static
 * variant. `?theme=light|dark` switches the page theme (components/ThemeScript).
 * The e2e suite (dev/e2e.spec.ts) drives this page.
 */

const SHOWCASE = fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../demos/reference-tables.md'),
  'utf8',
)

const NARROW = `
::docs-table[orbit push]{kind="options"}
| Option | Type | Default | Summary |
| --- | --- | --- | --- |
| \`--remote\` | \`string\` | \`origin\` | Remote to push to. |
| \`--format\` | \`table\\|json\\|yaml\` | \`table\` | Output format of the summary. |
| \`--parallel\` | \`integer\` | \`4\` | Concurrent uploads, 1 to 32. |
`

export default function ReferenceTables() {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-16 px-4 py-12 sm:px-6">
      <section data-testid="reference-showcase">
        <MarkdownRenderer markdown={SHOWCASE} variant="docs" />
      </section>

      <section data-testid="reference-narrow" style={{ maxWidth: 360 }}>
        <MarkdownRenderer markdown={NARROW} variant="docs" />
      </section>
    </main>
  )
}
