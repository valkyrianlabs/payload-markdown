# Payload Markdown Directives

Payload Markdown directives are Markdown-native structure. Use labels for visible titles and attributes for behavior.

## Syntax Rules

- Prefer `[Label]` for visible names.
- Use multiline attributes when a directive has more than one or two attributes.
- Boolean attributes may be bare only where the directive supports them.
- Close container directives with `:::` unless a specific structural closer is clearer.
- Start directive lines at the beginning of a top-level line. Markers inside list items, blockquotes or table cells render as text.
- A `:::` (or `:::entry[…]`) at column 0 directly after the last table row, or directly after a list item, closes or opens a directive as written: the table or list ends there. An indented `:::` under a list item is still part of the item.
- Wrap attributes in `{…}`. Other text after `:::name` makes the line render as text.
- `directive-spec.json` in this folder lists every directive, attribute, allowed value and close marker; it is generated from the renderer.

Example:

```md
:::card[Fast Setup]{
  href="/getting-started/installation"
  linkScope="title"
  icon="@fa-duotone/bolt"
}
Install, configure, ship.
:::
```

## Directive Inventory

- `:::callout`
- `:::details`
- `:::toc`
- `:::steps`
- `:::cards`
- `:::card`
- `::button`
- `:::buttons`
- `::badge`
- `:::badges`
- `:::tabs`
- `:::tab`
- `:::section`
- `:::2col`
- `:::3col`
- `:::cell`
- `:::docs-table` (and `::docs-table` above a pipe table)
- `:::entry`
- `:::index`
- `:::related`
- `::usage` (and the ```` ```usage ```` fence)
- `:::exchange`
- Inline roles: `:kbd[…]`, `:since[…]`, `:deprecated[…]`, `:ref[…]`, `:fact[…]{id="…"}`

## Colour Palettes

Palettes are named colour themes. Use them to colour icons and recolour directives; never write CSS or Tailwind classes for colour.

- One icon: `icon="@pack/name palette=ubuntu"`. In a list, each entry carries its own palette, so order never swaps colours: `icon="@fa-brands/debian palette=debian, @fa-brands/ubuntu palette=ubuntu"`.
- `iconPalette="name"`: default for a directive's icons without their own (`card`, `cards`, `callout`, `button`).
- `palette="name"`: surface, border and link accent of `card`, `cards`, `callout`, `button`, `details`, `section`, `steps` or `tabs`, and the default for their icons. It combines with `theme`.
- Built-in palettes: every Tailwind hue (`red`, `orange`, `amber`, `emerald`, `teal`, `sky`, `violet`, `slate`, …). Sites can add more in code or in the Markdown Appearance global; `markdownGuide` and `markdownPalettes` list the real names.

```md
:::card[Linux]{
  icon="@fa-brands/debian palette=debian, @fa-brands/ubuntu palette=ubuntu"
  theme="glass"
}
Debian and Ubuntu support.
:::
```

## Callouts

Use callouts for information that changes how the reader should interpret or execute a task.

Attributes:

- `variant`: `note`, `info`, `tip`, `warning`, `danger`, or `success`
- `theme`: `soft`, `solid`, `glass`, or a configured theme
- `icon`: local icon reference, optionally `palette=<name>` after it
- `palette`, `iconPalette`: colour palettes (see Colour Palettes)
- `[Label]` or legacy `title`

```md
:::callout[Production migration]{variant="danger"}
Back up production data before reconciling schema changes.
:::
```

## Details

Use details for optional information, caveats, error shapes, compatibility notes, or advanced paths.

Attributes:

- `[Label]` or legacy `title`
- `open`: `open="true"` for initially open
- `theme`: `default`, `muted`, `glass`, or a configured theme

```md
:::details[Advanced notes]{theme="glass"}
These notes are useful after the basic setup is working.
:::
```

## Table Of Contents

Use a TOC on long pages with several H2 or H3 sections.

Attributes:

- `[Label]` or legacy `title`
- `depth`: `1` through `6`
- `theme`: `default`, `compact`, `sidebar`, or a configured theme

```md
:::toc[On this page]{depth="3" theme="compact"}
:::
```

## Steps

Use steps for ordered procedures. Start each step with a heading.

Attributes:

- `variant`: `default` or `cards`
- `layout`: `stack` or `grid` for card steps
- `columns`: `1`, `2`, `3`, `4`, or `auto` for card-step grid layout
- `numbered`: generated visible numbers for card steps
- `theme`: steps wrapper theme
- `stepTheme`: card theme for individual step cards

```md
:::steps{
  variant="cards"
  layout="stack"
  numbered
  stepTheme="cyan"
}

### Install

Install the package.

### Configure

Register the plugin.

:::
```

## Cards

Use cards for page maps, capability groups, related links, and compact summaries.

`:::cards` attributes:

- `columns`: `1`, `2`, `3`, `4`, or `auto`
- `href`: inherited or section-level link
- `linkScope`: `section`, `card`, or `title`
- `newTab`: open links in a new tab
- `theme`: cards container theme
- `cardTheme`: default child card theme

`:::card` attributes:

- `[Label]` or legacy `title`
- `eyebrow`
- `icon`
- `href`
- `linkScope`: `full` or `title`
- `newTab`
- `theme`

Use `linkScope="title"` when the card body contains buttons or links.

```md
:::cards{
  columns="3"
  cardTheme="muted"
}

:::card[Configuration]{
  href="/configuration"
  linkScope="title"
}
Code, themes, icons, and renderer defaults.
:::

:::
```

## Buttons

Use button links for clear actions. Do not use snippet-only names such as `::button_icon` in source.

`::button` attributes:

- `href`: required
- `variant`: `primary`, `secondary`, `outline`, `ghost`, or `link`
- `size`: `sm`, `md`, or `lg`
- `icon`: local icon reference, optionally `palette=<name>` after it
- `iconPosition`: `left` or `right`
- `palette`: button fill, label and border colours; `iconPalette` for the icon
- `newTab`
- `ariaLabel` for icon-only buttons

`:::buttons` attributes:

- `align`: `left`, `center`, or `right`
- `stack`: `mobile`, `always`, or `never`
- `gap`: `sm`, `md`, or `lg`

```md
:::buttons{align="center" stack="mobile" gap="md"}
::button[Read Docs]{href="/getting-started" variant="primary"}
::button[GitHub]{href="https://github.com/valkyrianlabs" variant="secondary" newTab=true}
:::
```

## Badges

Use badges for compact package, build, release, license, download, or status metadata. `::badge` renders an image from `https://img.shields.io`. When `href` is present, the renderer wraps the image in an anchor instead of using Shields' `link` query parameter.

`::badge` common attributes:

- `[Label]`: default image `alt` text
- `alt`: overrides label-derived image alt text
- `href`: optional link target
- `newTab`: opens the anchor in a new tab
- `style`, `logo`, `logoColor`, `logoSize`, `label`, `labelColor`, `color`, and `cacheSeconds`: encoded Shields query attributes

Curated resolvers:

- `type="static"` with `label`, `message`, and `color`
- `type="npm"` with `target="version"`, `target="downloads"`, or `target="license"` and `package`
- `type="npm" target="downloads"` accepts `interval`; default is `dw`
- `type="github" target="workflow"` with `repo` and `workflow`
- `type="github"` with `target="release"`, `target="license"`, or `target="stars"` and `repo`
- `type="debian" target="version"` with `package`
- `type="apt"` as an alias for `type="debian"`

Escape hatches:

- `path`: Shields path not covered by a curated resolver, such as `badge/coverage-95%25-brightgreen`
- `src`: full `https://img.shields.io` URL only

`:::badges` attributes:

- `align`: `left`, `center`, or `right`
- `gap`: `sm`, `md`, or `lg`
- `wrap`: `true` or `false`

```md
:::badges{
  align="center"
  gap="md"
  wrap=true
}
::badge[npm]{
  type="npm"
  target="version"
  package="@valkyrianlabs/payload-markdown"
  href="https://www.npmjs.com/package/@valkyrianlabs/payload-markdown"
}
::badge[build]{
  type="github"
  target="workflow"
  repo="valkyrianlabs/payload-markdown"
  workflow="deploy.yml"
}
:::
```

## Tabs

Use tabs for equivalent alternatives. Avoid tabs when the content is sequential.

`:::tabs` attributes:

- `default`: selected tab value on first render
- `theme`: tabs container theme
- `tabTheme`: default panel theme
- `sync`: a key shared by tab sets that offer the same choice (`sync="os"`); picking a tab in one switches every set on the page with that key to the tab with the same `value`, and the reader's choice is remembered. Use the same tab values in every set with the key. An empty `sync` is `invalid-tabs-sync`.

`:::tab` attributes:

- `[Label]` or legacy `label`
- `value`
- `theme`
- `disabled`

````md
:::tabs{default="pnpm" theme="glass" tabTheme="muted"}

:::tab[pnpm]{value="pnpm"}
```bash
pnpm add package-name
```
:::

:::tab[npm]{value="npm"}
```bash
npm install package-name
```
:::

:::
````

## Reference Tables

Use `docs-table` for reference material: options, config keys, commands, parameters, env vars, paths, error and exit codes, support matrices, problems and glossaries. Rows get stable anchors (`#orbit-push-format`), typed values and collapsible details; the Markdown still reads as a table.

Write the table where it belongs in the page, not in a separate dump. Keep rows the reader needs; leave out internal or redundant ones.

- Upgrade an existing pipe table with one line above it (no closer needed):

```md
::docs-table[orbit push]{kind="options"}
| Option | Type | Default | Summary |
| --- | --- | --- | --- |
| `--format` | `table\|json\|yaml` | `table` | Output format. |
| `--dry-run` | `flag` | | Print what would be sent. |
```

- Use `:::entry` blocks when a row needs prose, code or callouts; the first paragraph is the summary, the rest is the detail. Nested entries are child rows (options under a command):

````md
:::docs-table[orbit commands]{kind="commands" expand="1"}

:::entry[remote add]{args="<name> <url>"}
Add a remote and fetch its index.

:::entry[--mirror]{type="flag" since="2.1"}
Make this replica an exact copy of the remote.

Files that exist only here are deleted on the next sync.
:::

:::

:::
````

- Join both: a pipe table for the brief list, plus `:::entry[name]` blocks with the same names for details.
- Kinds: `options`, `params`, `fields` (tree by `.`), `commands`, `returns`, `errors`, `exit-codes`, `env`, `paths` (tree by `/`), `matrix` (yes/no/partial marks), `problems` and `terms` (list layout), `generic`. `directive-spec.json` (`docsTable.kinds`) has their columns and header aliases, plus any site kinds and presets.
- Attributes: `layout` (`table`, `tree`, `list`), `tree="."`, `expand` (`all`, `none`, a depth), `details` (`closed`, `open`), `filter`, `columns`, `dense`, `striped`, `stack="never"`, `#id`. On `entry`, any attribute other than `kind`, `fact`, `id`, `open`, `theme`, `palette` is a field: `type` (alternatives split on `|`), `default`, `required`, `since`, `deprecated`, `aliases`, `args`, `summary`, or your own.
- `:::entry` on its own is a single reference block (one endpoint, one function).
- Source bindings are optional: `from="cli:push"` on the table, a `fact` column, or `fact="…"` on an entry name the source fact a row documents, for `pmdocs facts check`. Bind only what the source knows; blank cells are fine, a row you add yourself in a `from` table takes a `fact` of `-` (never bound), and the values stay written in the Markdown. When the docs are right and the source is wrong, fix the source.
- With collapsed rows, the page needs the package stylesheet and the client component (as for tabs); `details="open"` with the default `expand` is fully static.

## Entry Index

`:::index` lists the page's reference entries (docs-table rows and standalone `:::entry` blocks) as links with their summaries. Close it on the next line, like `:::toc`:

```md
:::index{kind="command"}
:::

:::index[Deprecated]{deprecated}
:::
```

- `kind`: entry kinds, comma-separated (`command`, `option`, `field`, …; a table kind such as `fields` stands for its rows); omitted lists every entry.
- `since="1.28"`: entries whose `since` field is that value; `deprecated`: entries with a `deprecated` field; `sort="name"` (default `source`).
- `[Label]` or `title`: an optional label (not a heading); `theme`, `palette`, `#id`.
- Matches from several tables are grouped under each table's caption. Nothing matched renders "No entries." (`index-empty`, info). Page scope only.

## Related Links

`:::related` renders a plain Markdown list of links as compact cards. One item per link; the first link is the card's title and target, the rest of the item its description:

```md
:::related
- [Remotes](/guide/remotes) How replicas find each other.
- [Sync settings](/reference/configuration#sync)
:::
```

- The `[Label]` (default "Related") is a label, not a heading. Use it instead of a "Related" or "See also" heading followed by a list.
- Keep the links ordinary inline links (not reference-style). Items without a link are `related-item-no-link`; a block with no linked item is `related-no-links`.
- The host may fill in a missing title (empty link text or the bare URL) and a missing description through `resolve.page`.

## Inline Roles

Inline roles, `:name[label]{attributes}`, go inside sentences and table cells. Only these five names are roles; any other `:word[` stays text.

```md
Press :kbd[Ctrl+C] to stop a sync. Pushing a single file works :since[2.4]
(the old form is :deprecated[3.0]); see :ref[orbit push --format].

| Option | Default |
| --- | --- |
| `--parts` | :fact[`4`]{id="cli:push --parts" field="default"} |
```

- `:kbd[Ctrl+Shift+P]`: key caps, keys separated by `+`; `:kbd[Ctrl++]` is Ctrl and the plus key.
- `:since[1.24]`, `:deprecated[1.30]`, `:deprecated[]`: version badges. Inside a reference entry (a row's cells, detail or `:::entry` body) they also fill the entry's `since` / `deprecated` field when the entry does not state it.
- `:ref[orbit push --format]`: a link to a reference entry on the page, titled with its summary. The target is the label, or `to="…"` (`:ref[the format flag]{to="--format"}`); `#id` names an entry or heading id. Any trailing part of "table caption + entry path" that covers the entry's own name matches (`--format`, `push --format`); when two tables both have `--format`, write more of the path. Unmatched references are reported and render as text.
- `:fact[value]{id="<source>:<id>" field="…"}`: a value bound to a fact for `pmdocs facts check`; `field` defaults to `value`. It renders as the label alone. Leave the label empty (`:fact[]{id="…"}`) only to have `pmdocs facts fill` write it.
- Write `\:kbd[x]` for literal text. Roles are never read in code, raw HTML, URLs or directive marker lines, nor after a letter, digit, `_` or `:` (`a:kbd[x]`, `10:30[1]` stay text).
- Plain text (heading ids, the TOC, entry names, cell values) uses the label: `## Copy with :kbd[Ctrl+C]` gets the id `copy-with-ctrl-c`.

## Code Fences

Fence meta follows the language: ```` ```yaml title="orbit.yaml" {3-4} ins={6} del={2} wrap nolines ````. `title` is a caption, `{…}` highlights lines, `ins`/`del` mark added and removed lines, `wrap` soft-wraps, `nolines` hides numbers. A fence needs a language to carry meta (`text` for plain blocks). Unknown tokens are `unknown-code-meta`, malformed ranges and unterminated quotes `invalid-code-meta`; both are info and never fail a check.

Use `terminal` for shell sessions: `$ ` starts a command (a trailing `\` continues it), every other line is output. The copy button then copies only the commands.

````md
```bash terminal
$ orbit sync --remote origin
Synced 1 remote.
```
````

## Usage Synopses

Write a command synopsis with `::usage[…]` (or a ```` ```usage ```` fence for several lines; a blank line separates synopses) instead of aligning continuation lines by hand. Options link to the nearest `docs-table` row with the same name or alias.

```md
::usage[orbit remote add <name> <url> [--mode mirror|two-way|read-only] [--yes]]
```

`<name>` is a placeholder, `[…]` an optional group, `a|b` alternatives, `...` repetition. No attributes. Diagnostics: `usage-empty`, `usage-unbalanced`.

## Request and Response

`:::exchange[Title]` pairs code blocks: the first is the request, the others its responses (side by side when wide). Titles that start with a status (`201 Created`) or a method (`DELETE /v1/x`) get badges. Fewer than two code blocks is `exchange-needs-pair`.

`````md
:::exchange[Create a remote]

```text title="POST /v1/remotes"
{ "name": "origin" }
```

```json title="201 Created"
{ "name": "origin", "mode": "mirror" }
```

:::
`````

## Layout

Use layout directives sparingly for dense overview pages.

- `:::section` supports `theme`.
- `:::2col` and `:::3col` support `theme` and `cellTheme`.
- `:::cell` supports `theme`.
- `:::endcol` explicitly closes an active grid.
- `:::endsection` explicitly closes an active section.

```md
:::2col{cellTheme="panel"}

### Field Mode

Use for long-form docs, posts, and articles.

### Block Mode

Use when Markdown is one block in a layout builder.

:::
```
