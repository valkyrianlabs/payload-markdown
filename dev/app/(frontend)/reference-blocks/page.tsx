import { MarkdownRenderer } from '@valkyrianlabs/payload-markdown/server'

/**
 * Synced tabs, related links and the entry index. Two renderers on one page
 * share the `os` sync key, an unsynced set has the same tab values, and the
 * first set's panels differ in height so a switch above the clicked set would
 * move it. The e2e suite (dev/e2e.spec.ts) drives this page.
 */

const FIRST = `
# Install orbit

:::tabs{sync="os"}

:::tab[Linux]{value="linux"}
\`\`\`bash
sudo apt install orbit
\`\`\`
:::

:::tab[macOS]{value="macos"}
\`\`\`bash
brew install orbit
\`\`\`

Homebrew puts the binary in \`/opt/homebrew/bin\`.

Make sure that directory is on your \`PATH\`.

Restart the shell after installing.
:::

:::tab[Windows]{value="windows" disabled}
Not available yet.
:::

:::

:::tabs

:::tab[Linux]{value="linux"}
Unsynced Linux notes.
:::

:::tab[macOS]{value="macos"}
Unsynced macOS notes.
:::

:::

:::related[See also]
- [Remotes](/guide/remotes) How replicas find each other.
- [Sync settings](/reference/configuration#sync)
:::

:::index{kind="command"}
:::

::docs-table[orbit commands]{kind="commands"}
| Command | Summary |
| --- | --- |
| \`orbit sync\` | Sync now. |
| \`orbit pull\` | Fetch without merging. |
`

const SECOND = `
## Configure

:::tabs{sync="os"}

:::tab[Linux]{value="linux"}
Config lives in \`/etc/orbit/orbit.toml\`.
:::

:::tab[macOS]{value="macos"}
Config lives in \`~/Library/Application Support/orbit/orbit.toml\`.
:::

:::tab[Windows]{value="windows"}
Config lives in \`%APPDATA%/orbit/orbit.toml\`.
:::

:::
`

export default function ReferenceBlocks() {
  return (
    <main className="mx-auto w-full max-w-3xl space-y-16 px-4 py-12 sm:px-6">
      <section data-testid="blocks-first">
        <MarkdownRenderer markdown={FIRST} variant="docs" />
      </section>

      {/* Room to scroll, so the second set can sit mid-viewport. */}
      <div style={{ height: '120vh' }} />

      <section data-testid="blocks-second">
        <MarkdownRenderer markdown={SECOND} variant="docs" />
      </section>

      <div style={{ height: '120vh' }} />
    </main>
  )
}
