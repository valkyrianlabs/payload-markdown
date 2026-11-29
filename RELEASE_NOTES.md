# Payload Markdown release notes

<!-- vl-release:entry version=1.9.3 -->
## 1.9.3 — Builds with Tailwind 3 no longer fail on the renderer stylesheet

_Released 2026-11-29_

1.9.1 and 1.9.2 broke the build of any app that runs the renderer stylesheet through Tailwind 3's
PostCSS plugin:

```
CssSyntaxError: .../payload-markdown/dist/components/MarkdownRenderer/index.css:
`@layer base` is used but no matching `@tailwind base` directive is present.
```

The reference-table styles put their no-script and print rules in the `base` cascade layer, so they
out-rank Tailwind 4's preflight rule for `[hidden]`. Tailwind 3 reads a literal `@layer base` as its
own directive. The stylesheet now writes the layer name with a CSS escape, which Tailwind 3 leaves
alone and browsers read as the same `base` layer. Rendering is unchanged on Tailwind 4, Tailwind 3
and without Tailwind.

If you pinned 1.8.1 to work around this, 1.9.3 is safe to take.

<!-- vl-release:entry version=1.9.2 -->
## 1.9.2 — Reference companions: inline roles, synopses, fence meta, exchanges and indexes

_Released 2026-11-29_

The rest of the reference-documentation feature set that started with `docs-table` in 1.9.1. The syntax is additive: content that uses none of it renders byte for byte as before.

Content that already contained what is now syntax changes:

- **Code-fence info strings.** A fence that carried `title="…"`, `{2,4-6}`, `ins={…}`, `del={…}`, `wrap`, `nolines` or `terminal` after its language now acts on it. Other words after the language (```` ```js filename.js ````) are ignored as before and reported as an info hint, which never fails a strict check or an MCP write.
- **A fence with the language `usage`** renders as a command synopsis instead of plain code.
- **`:kbd[`, `:since[`, `:deprecated[`, `:ref[` and `:fact[`** at the start of a word in prose are now inline roles. Write `\:kbd[` for the literal text.
- **`::usage`, `:::exchange`, `:::related` and `:::index`** used to be reported as unknown directives and rendered as text; they now render.

###### Inline roles: `:name[label]{attributes}`

A third directive form for things that live inside sentences and table cells. Five names are roles; any other `:word[` stays text, `\:kbd[x]` escapes one, and nothing is read inside code, raw HTML or URLs.

```md
Press :kbd[Ctrl+C] to stop a sync. Pushing a single file works :since[2.4];
see :ref[orbit push --format] for machine-readable output.
```

- `:kbd[Ctrl+C]` renders key caps; `:since[1.24]` and `:deprecated[1.30]` render version badges and, inside a reference entry, fill that entry's `since` / `deprecated` field when it does not state one.
- `:ref[…]` links to a reference entry on the page by name, path or `#id`, with the entry's summary as the link title. A target that is not on the page is asked of the new `resolve.ref` host function; with no answer it is reported as `unresolved-ref`, and a resolver that throws as `ref-resolve-failed`.
- `:fact[36972]{id="config:device.port"}` shows the value exactly as written and binds it to a source fact for `pmdocs facts check`. The renderer only validates the syntax; nothing is fetched at render time and the id never reaches the HTML.

###### `::usage`: synopses that wrap

`::usage[orbit remote add <name> <url> [--mode mirror|two-way] [--yes]]` (or a ```` ```usage ```` fence for several lines) tokenises a command synopsis, wraps it at group boundaries with a hanging indent, and links each option to its row in the nearest `docs-table`.

###### Code fences carry meta

After the language: `title="…"`, highlighted lines `{2,4-6}`, `ins={…}` / `del={…}` marks (with a `+` / `−` gutter mark, not colour alone), `wrap`, `nolines`, and `terminal`. In a `terminal` block, lines starting with `$ ` are commands and everything else is output; the copy button copies only the commands. Unknown meta is reported as an info hint (`unknown-code-meta`), malformed ranges as `invalid-code-meta`.

###### `:::exchange`, `:::related`, `:::index` and synced tabs

- `:::exchange[Title]` pairs the code blocks inside it as a request and its responses, side by side when there is room, with status and method badges read from the fence titles.
- `:::related` renders an ordinary Markdown list of links as compact cards. A host can fill in missing titles and descriptions through `resolve.page`.
- `:::index{kind="command"}` lists the page's reference entries as links: every command, every config key, everything `deprecated`, everything `since="1.28"`.
- `:::tabs{sync="os"}`: tab sets with the same key switch together and remember the reader's choice.

###### Bindings: a row that is deliberately unbound

In a `docs-table` with `from`, a `fact` of `-` (a `fact` cell, or `fact="-"` on an entry) marks a row the author adds on purpose: it has no source binding, so `pmdocs facts check` leaves it alone.

###### For integrators

- `MarkdownRenderConfig.resolve` (`ref`, `page`): optional host lookups, sync or async, server side only.
- `directive-spec.json` gains the keys `inline`, `codeFences`, `usage`, `exchange`, `related`, `index`, `tabs.sync` and `docsTable.bindings.unbound`; `docs-table-vectors.json` gains vectors for inline roles and the unbound marker, and an optional per-vector `inlineFacts` list. `specVersion` is unchanged and existing vectors are byte-identical.
- The editor linter and the skills' checker report the same diagnostics as the renderer for the new syntax; the checker now prints info findings as `info:` without failing.

<!-- vl-release:entry version=1.9.1 -->
## 1.9.1 — Reference tables: docs-table and entry

_Released 2026-11-28_

Reference documentation (options, config keys, commands, exit codes, paths, support matrices, glossaries) gets a structured primitive. The new syntax is additive: existing content renders as before, except Markdown where a closing `:::` sat directly under a table row or a list item, which now closes its directive instead of being swallowed (see “A friendlier grammar” below).

##### `docs-table`: an ordinary pipe table, upgraded

Put `::docs-table[Caption]{…}` on the line above an existing pipe table (a blank line between is fine). The table still reads as a table on GitHub; the rendered version gets a caption, a stable anchor per row, typed columns and, for dotted names, a tree:

```md
::docs-table[Sync settings]{kind="fields"}
| Key | Default | Meaning |
| --- | --- | --- |
| `sync.interval` | `30s` | How often a remote is polled. |
| `sync.conflicts.strategy` | `keep-both` | What happens when both sides changed a file. |
```

The container form `:::docs-table … :::` holds the table plus `:::entry` blocks. An entry with the same name as a row joins it: its attributes add fields and its body (lists, code, callouts, anything) becomes the row's expandable detail. Entries can also be the only source of rows, and nest for command trees:

```md
:::docs-table[orbit commands]{kind="commands" expand="1"}

:::entry[remote add]{args="<name> <url>"}
Add a remote and fetch its index.

:::entry[--mode]{type="mirror|two-way|read-only"}
How this replica syncs with the remote.
:::

:::

:::
```

- **Layouts:** `table` (default), `tree` (indented rows with depth guides and disclosure buttons, `expand="all|none|N"`) and `list` (stacked blocks). A container narrower than 36rem stacks rows into blocks with each value beside its label (`stack="never"` keeps the table).
- **Details:** an entry's body is a detail row under its row, collapsed by default; `details="open"` on the table, or `open` / `open="false"` on an entry, changes that. `summary="…"` on an entry is its summary when the body has no first paragraph.
- **Interactive, and readable without JavaScript:** `MarkdownRenderer`'s client component toggles rows and details, adds expand all / collapse all, a filter box (`filter`, or `filter="Placeholder…"`) that matches names and summaries, keeps ancestors visible and announces the count, a copy-link button on every row, and opens, scrolls to and focuses the row named in the URL fragment (also inside a tab). Everything is a real `<table>` with row and column headers, explicit table roles (so the stacked layout keeps its semantics) and `<button aria-expanded aria-controls>` controls. Without scripting and in print every row and detail is shown and the controls are hidden. Pages that render with `renderMarkdown()` and mount neither the stylesheet nor `MarkdownRendererClient` should use `details="open"` and the default `expand` for fully static output.
- **Typed fields:** names as code with their anchor, types as chips (alternatives split on `|`; a type cannot contain a literal `|`), defaults as code, `since`, `deprecated` and `required` as badges, `args` after the name, `yes`/`no`/`partial` as marks in `matrix` tables; other fields become a column when listed in `columns`, otherwise a labelled line in the detail. A `<placeholder>` written without code in a name cell stays literal, so `remote add <name>` joins `:::entry[remote add <name>]`.
- **Ids:** `<caption>-<path>`, for example `sync-settings-sync-conflicts-strategy`, unique per page and never dependent on row order. `#id` on a table or an entry is slugged the same way and starts with a letter, so an id cannot clobber page globals such as `__next_f`.
- **`:::entry` on its own** is a single reference block (one endpoint, one function).
- **Design, themes and palettes:** a framed table with a caption bar, a sticky header when `--pmd-docs-max-height` makes it a scroll context, hover, target and focus states, in both colour schemes. Theme groups `docsTable` (`default`, `panel`, `muted`, `glass`, `plain`) and `entry` (`default`, `muted`, `glass`, `plain`), exported from the root as `DEFAULT_DOCS_TABLE_THEMES` and `DEFAULT_ENTRY_THEMES`; `dense`, `striped`, `palette="…"`; optional tokens `--pmd-docs-rule`, `--pmd-docs-head-bg`, `--pmd-docs-hover`, `--pmd-docs-stripe`, `--pmd-docs-guide`, `--pmd-docs-indent`, `--pmd-docs-max-height` and `--pmd-docs-scroll-margin`; hooks `data-directive="docs-table"`, `vl-md-docs-table`, `vl-md-entry`.

##### Kinds and presets

`kind` picks default columns, header names (`Meaning` is the summary), field rendering and layout: `options`, `params`, `fields`, `commands`, `returns`, `errors`, `exit-codes`, `env`, `paths`, `matrix`, `problems`, `terms`, and `generic` (the default). Sites change or add kinds in config, layered like themes; row kinds can follow name prefixes (`entryKinds: [{ kind: 'option', prefix: '-' }]`):

```ts
payloadMarkdown({
  docs: { kinds: { options: { fields: { summary: { label: 'What it does' } } } } },
  directives: { presets: { flags: { use: 'docs-table', attributes: { kind: 'options' } } } },
})
```

A preset gives a short name (`:::flags`, `::flags`) that the renderer, the editor's linter, completions and close labels accept wherever the base directive is. `docs` and `directives` are also accepted per collection and on `renderMarkdown`. Invalid presets are reported once per render with the new diagnostic source `config`.

##### Source bindings (syntax)

`from`, `keep`, `omit` and `complete` on `docs-table`, `fact` on `entry`, and a column headed `fact` prepare tables for `pmdocs facts`. They are optional; the renderer only checks their syntax (`invalid-binding`) and passes them on in `entries`. It never reads facts, the page content stays what the author wrote, and the `fact` column is not rendered. Synthetic tree parents are never bound; bound rows that share a key are `duplicate-key`.

##### A friendlier grammar

In CommonMark a line directly under a table row is another row, and a line directly under a list item continues it. So a `:::` (or `:::entry[…]`) written right after the last row never closed its directive. Now a whole-line container marker at column 0 that Markdown would swallow this way, as a table row or as a lazy continuation of a list item or blockquote paragraph, ends that table, list or blockquote and takes effect, exactly as if a blank line preceded it. This applies to every container directive, in the renderer, the editor's linter and close labels alike. Markers inside a cell, indented under a list item, after `>` or in code are unchanged and still reported. Only input that was reported as broken before (`nested-directive-marker`, usually with `unclosed-directive`) renders differently.

##### Structured output and diagnostics

- `renderMarkdownDocument` and `renderMarkdown` return `entries` (type `DocEntry` from `payload-markdown/render`): id, name, path, depth, kind, binding key, fields as authored, comparable values, summary, binding, parent and table, in document order.
- New diagnostics with stable codes, reported identically by the renderer and the editor: `docs-table-no-table`, `docs-table-multiple-tables`, `duplicate-entry`, `entry-field-conflict`, `unknown-kind`, `unknown-column`, `invalid-binding`, `entry-outside-table-with-children`, `docs-table-too-deep` (trees are capped at 16 levels), `duplicate-key` and `invalid-id` as warnings; `entry-unmatched` (an entry that matches no row) and `entry-attribute-typo` (`kidn=` for `kind=`) as `info`, which never fail a strict check. The editor linter now also carries `info` severity.
- `directive-spec.json` gains the two directives (`docs-table` is listed once, as a container, with `forms` and `leaf` describing its one-line form; `entry` has `openAttributes`), the kinds, the row, id and binding rules, and `notes`: readers must ignore keys, attribute `format` values and optional fields they do not know. `getDirectiveSpec({ docs, directives })` includes a site's kinds and presets.
- New package export `payload-markdown/docs-table-vectors.json`: Markdown inputs with the tables, rows, bindings, cell values, entries and diagnostics the renderer extracts, for tools that read the same syntax.

##### Agents

`markdownGuide` shows reference-table examples, and the bundled skills explain when to use reference tables and to bind only what the source knows. The skills' `check_payload_markdown_doc.py` understands the new spec fields, presets and the grammar change, checks reference tables line by line (one-line form without a table, unknown kinds, bindings, ids), prints findings with the renderer's codes (`--json`), and is tested against every docs-table vector. It no longer reports boolean attribute values, which the renderer accepts.

##### Packaging

`styles.css` is compiled from its SCSS source (`pnpm build:styles`); the empty `index.css.map` and its `sourceMappingURL` comment are gone. The rules for existing directives are unchanged.

### Dependencies

- The minimum Node.js version is now 20.19.0 (was 20.9.0): the HTML parser's `entities` 9
  dependency requires it. Node.js 20 itself is past end of life; Payload 3.94 needs Node.js
  22.23.5, 24.22.3 or 26.13.1 and later.

- Raw HTML in Markdown is now parsed with parse5 8.1 (through `rehype-raw` / `hast-util-raw` 9.2),
  which fixes a series of crash, denial-of-service and mutation-XSS issues in the HTML parser.
  Content that used to fail with "Failed to render markdown." because of such input, for example a
  pair of lone low surrogates inside a raw HTML block or an `<svg><select><template>` shape, now
  renders (still sanitized), and pathologically nested raw HTML fails in a fraction of the time.
- GFM tables keep the line breaks between their rows and cells inside the `<table>` instead of
  collecting them as a run of blank lines in front of it. The table renders exactly as before
  (whitespace between table elements is not displayed); only the HTML string differs, so exact
  snapshots of rendered tables need updating.

- The package's `engines.pnpm` is now `>=9` (was `^9 || ^10`), so projects installing it with
  pnpm 11 or 12 no longer get an unsupported-engine warning.

<!-- vl-release:entry version=1.9.0 -->
## 1.9.0 — Directive registry groundwork and a callout theme hint

_Released 2026-11-28_

This release reorganises how directives are defined inside the package, in preparation for new reference-documentation directives. Rendered HTML, headings, links and text are unchanged for existing content, checked byte for byte against 1.8.1 on this repository's docs and two other docs sets. `directive-spec.json` and the public exports are unchanged too. The only difference in diagnostics is the callout hint below. There is nothing to migrate.

##### Callout theme hint

A callout written with a variant name as its theme, such as `:::callout{theme="warning"}`, is a common mix-up: `theme` picks the surface (`soft`, `solid`, `glass`) and `variant` the colour. The renderer, `markdownValidate` and the editor now say so:

```text
Unknown theme "warning" on "callout". Falling back to "soft". "warning" is a callout variant; use variant="warning".
```

Rendering is unchanged: the callout still falls back to the default theme and the `note` variant, so fix the markdown to get the intended colour. A custom callout theme that is really named like a variant is not reported.

<!-- vl-release:entry version=1.8.1 -->
## 1.8.1 — Colour palettes for icons and directives

_Released 2026-10-14_

#### Colour each icon by name

Palettes are named colour themes that markdown references directly. Each entry of an `icon` list can carry its own palette, so a card can show Debian red next to Ubuntu orange without site CSS:

```md
:::card[Linux]{icon="@fa-brands/debian palette=debian, @fa-brands/ubuntu palette=ubuntu" theme="glass"}
Debian and Ubuntu support.
:::
```

The palette travels with the icon: reordering the list never swaps colours, and the same icon can appear twice in different colours. `iconPalette="name"` sets a default for a directive's other icons, and `palette="name"` recolours the surface, border and links of a card, cards grid, callout, button, details, section, steps or tabs (and its icons), on top of the structural `theme`.

- **Real SVG paint:** brand icons that set no fill (Font Awesome brands) take the palette colour instead of rendering black; duotone icons get separate primary and secondary colours (`color`, `secondaryColor`, `secondaryOpacity`); icons with explicit colours are recoloured only when a palette is applied.
- **Light and dark:** palettes take optional `dark` colours and follow the same colour-scheme switch as the directive defaults.
- **Built in:** every Tailwind hue (`red`, `orange`, `amber`, `emerald`, `teal`, `sky`, `violet`, `slate`, …) works without setup.
- **Safe values:** colours must be hex, a numeric colour function, a CSS colour name, `currentColor`, `transparent` or `var(--token)`; anything else is rejected, so palettes cannot inject CSS.
- Markdown without palettes renders exactly as before.

#### Manage palettes without code changes

`payloadMarkdown({ palettes: [...] })` (and per collection, or per render) defines palettes in code. Set `appearance: true` to add the **Markdown Appearance** global, where editors create and edit palettes in the admin, with colour swatches, and markdown picks them up live: no CSS, config change or rebuild. Rendering reads the global at most once per `cacheTtl` (30 s) per server process, never per icon; a save refreshes that process's cache and revalidates statically rendered Next.js pages. If the global cannot be read, renders keep the last palettes loaded and retry shortly. Concurrent palette saves from MCP re-read the global so they do not overwrite each other.

Enabling `appearance` adds a global: regenerate the import map, and on a SQL database create and run a migration. Until then renders use the configured palettes and log one warning.

#### MCP and editor support

- New MCP tools `markdownPalettes`, `markdownPaletteSave` and `markdownPaletteDelete`. Writes need the API key's `Update` permission on the global (expose it with `globals: { 'markdown-appearance': { enabled: true } }` in `withPayloadMarkdownMcp`) and pass Payload access control. Saves validate every colour and return advisory contrast notes.
- `markdownGuide` lists every palette with its colours, and `markdownValidate` reports unknown palettes.
- The markdown editor completes palette names (after `palette=`, `iconPalette=` and inside icon lists) and warns about unknown palettes and icon options, including palettes created in the admin after the app was built.
- `renderMarkdown(markdown, { settings: payload })` includes admin palettes too, and `loadMarkdownPalettes(payload)` returns them (cached) for other uses.

#### Fixes

- Icon-only buttons now get the `pmd-button--icon-only` class, so they render square as intended in 1.8.0 (the class was dropped while rendering).
- The table of contents has a little more space below its list.
- A callout or button `icon` list with more than one entry now reports that only the first icon is shown, instead of dropping the rest silently.

<!-- vl-release:entry version=1.8.0 -->
## 1.8.0 — Light and dark directive themes, polished defaults, multi-icon cards

_Released 2026-10-13_

#### Light and dark, following your site

Directive defaults (cards, callouts, tabs, steps, details, the table of contents, buttons) now have a light and a dark palette. Before this release they were dark only, so on a light page they showed dark panels, and on a light OS setting the text inside them could turn dark on dark.

- **`colorScheme`:** a new renderer option. `auto` (default) follows Tailwind's `dark:` variant, which your app compiles, so it tracks a `.dark` class or `data-theme` attribute when you declare one with `@custom-variant dark`, and the OS preference otherwise. `light` and `dark` pin the palette; use `dark` for a site that is always dark. It can be set in plugin, collection, or scope config, or on `MarkdownRenderer`.
- **Design tokens:** every directive colour reads a public CSS custom property first, and the plugin never sets them, so your value always wins: `--pmd-surface`, `--pmd-surface-muted`, `--pmd-border`, `--pmd-accent`, `--pmd-accent-hover`, `--pmd-code-bg`.
- **Your design system:** when those tokens are unset, surfaces and borders use your Tailwind theme's `--color-card` and `--color-border` if it defines them, so directives match a shadcn-style app's cards.
- **Dark sites:** the dark palette is unchanged. Output rendered without `MarkdownRenderer` keeps it unless a container applies `PMD_COLOR_SCHEME_CLASS_NAMES` from `payload-markdown/render`.
- **Contrast:** the text in each directive's defaults (titles, bodies, links, captions, tab labels, buttons) is checked against WCAG AA in both schemes by the browser test suite. Primary buttons move to a slightly deeper cyan so white labels pass AA; small captions (eyebrows, the TOC title) derive from the body text colour so they stay legible on tinted surfaces.

#### Consumer classes win over conflicting defaults

`className` and `wrapperClassName` are merged over the renderer defaults: a class that sets the same utility as a default replaces it, so `prose-a:font-bold` reliably beats the default `prose-a:font-medium`. Before, two classes of equal specificity resolved by stylesheet order, and an override could silently lose. Variant presets now reliably override the base defaults the same way (for example `compact` line height).

#### Grids follow their container

`columns` on `:::cards`, step grids, and `:::2col`/`:::3col` is now a maximum: a grid fits as many columns as its own width allows, instead of switching at viewport breakpoints. `columns="4"` shows four cards across a wide layout, steps down to three or two in a content column or sidebar, and one on a phone.

#### Bash highlighting

`bash` is in the default languages, so fences tagged `bash`, `sh`, `shell`, `zsh`, or `shellscript` are highlighted without extra config.

#### Directive content matches the page

Markdown inside cards, callouts, details, tabs, and steps now renders with the same typography as the rest of the document. Before this release, those bodies dropped Tailwind Typography: lists lost their bullets, links were unstyled, inline code had no chip, tables and quotes collapsed into plain text, and body text and code were larger than on the page. Directive chrome (card titles, eyebrows, tab triggers, step numbers, the table of contents) stays `not-prose`. Your typography overrides in `config.className` now reach directive bodies too.

#### Sharper defaults across directives

- **Cards:** titles use the heading colour and eyebrows a muted body colour. Linked cards brighten their border and title on hover. Title links show hover and focus states. Section-wide links get a rounded focus ring. A standalone card gets vertical margin.
- **Card icons:** spaced clear of the eyebrow, 16px below it and 12px above the title.
- **Colour card themes:** `cyan`, `violet`, `emerald`, `amber`, and `danger` get a tinted border and a stronger tint, so they are distinguishable.
- **Callouts:** each variant has a tinted edge and a coloured title and icon. The `soft`, `solid`, and `glass` themes look distinct again; the variant tint used to override the theme background. **`tip` callouts are now violet**, so they no longer match `info`. An icon on a wrapped title aligns with the first line, and an icon with no title sits beside the body.
- **Tabs:**
  - Inactive, hover, active, focus, and disabled triggers are visibly different. Before, they shared one colour, and disabled tabs looked enabled.
  - A panel holding only a code block shows just the code block.
  - `underline` and `pills` restyle the triggers as their names suggest.
- **Steps:**
  - Default steps have even spacing and styled step titles.
  - Step cards are no longer indented or offset by list styles.
  - Step cards in a grid stretch to the row height.
- **Table of contents:** the title reads as a label, entries indent by heading level, and links have a hover state.
- **Details:** the summary has a hover state, and a long summary wraps under its own text.
- **Sections and cells:** no extra space above the first child or below the last. Cells use normal margins instead of a flex gap.

#### Typography, code, and mobile

- **Colours:** the base classes no longer depend on app tokens such as `text-foreground` or `border-border`. Those generated no CSS in apps without them, which left table rules bright white. Colours now come from Tailwind Typography's variables, with the neutral palette.
- **Tables:** honour GFM column alignment and scroll inside their own container on small screens.
- **Inline content:** images inside a sentence, such as a badge row, stay inline. Long inline code wraps.
- **Lists and quotes:**
  - List items match paragraph size in the `blog` and `compact` variants.
  - Ordered list numbers no longer hang outside the column.
  - Blockquotes drop the automatic curly quotes.
- **Footnotes and headings:** the generated "Footnotes" heading is visually hidden, and `h5`/`h6` use the heading colour.
- **Code blocks:** the copy button and line numbers stay in place when a long line scrolls. On pointer devices, the copy button appears on hover.
- **Code background:** set by the new `--pmd-code-bg` custom property. Code nested in a directive reads as a slightly darker well.
- **Buttons:** link buttons drop their side padding. Icon-only buttons are square and don't stretch on mobile. Wrapped labels are centred and readable.
- **Badges:** a `wrap="false"` badge row scrolls instead of widening the page.

#### Fixes

- `cellTheme` on `:::2col` and `:::3col` now applies to generated cells and to explicit cells without their own theme.
- Static shields.io badges whose label or message contains a hyphen no longer return "badge not found".
- Tabs nested inside a tab panel no longer switch each other's panels.
- A badge `path` copied from shields.io already percent-encoded (`coverage-95%25-green`) is no longer encoded twice into `95%2525`. Raw and encoded paths render the same badge.

#### Multiple icons on a card

`icon` on `:::card` accepts a comma-separated list, shown as a row of icons:

```md
:::card[Linux]{eyebrow="amd64 · Debian & Ubuntu" icon="@fa-brands/debian, @fa-brands/ubuntu"}
...
:::
```

#### Upgrade notes

Rendered HTML changed. Directive containers no longer carry `not-prose`. Directive colours are now `color-mix()` expressions over the `--pmd-*` tokens, and the renderer root carries the colour scheme classes. Bodies are prose and tagged `data-directive-body`. Tables are wrapped in a `div.pmd-table`. Card icons are wrapped in a `div.pmd-card__icons`. TOC entries carry `data-toc-level`. Custom CSS that targets those structures may need a look. If you rebuild your Tailwind CSS from the package `dist` as documented, the new classes are picked up automatically.

If your site switches themes with a class or attribute and has not declared `@custom-variant dark`, add it: without it, `auto` follows the visitor's OS setting rather than your switcher. A site that is always dark can set `colorScheme: 'dark'` instead.

<!-- vl-release:entry version=1.7.2 -->
## 1.7.2 — Install as payload-markdown, plus an agent skill installer

_Released 2026-10-08_

### `pnpm add payload-markdown`

The plugin is now also published under the short name `payload-markdown`:

```bash
pnpm add payload-markdown
```

`@valkyrianlabs/payload-markdown` stays fully supported, and nothing changes for apps that use it. Both names come from the same build and are released together at the same version, with identical files. The only differences are the package name and the name Payload's admin import map uses for the plugin's components, which follows whichever name you installed. Import from the name you installed (`payload-markdown/server`, `payload-markdown/mcp`, and so on) and install only one of them.

Switching an existing app to the short name: replace the dependency and the imports, point Tailwind's `@source` at `node_modules/payload-markdown/dist`, and run `payload generate:importmap`.

The duplicate-copies warning now reads `Duplicate copies of payload-markdown are loaded`, and also fires when both names are installed in one app.


### Install the agent skill with one command

The Claude Code and Codex skill that ships with the package now has an installer:

```bash
npx payload-markdown skill install
```

It installs the skill at `.claude/skills/payload-markdown` (Claude Code) and/or `.agents/skills/payload-markdown` (Codex). It picks the agents your project uses, updates copies that are already installed, and refuses to overwrite local edits or an unrelated directory unless you pass `--force`. Use `--agent claude|codex|all` and `--dir <path>` to choose. Run it again after upgrading the package.

### Know when the skill is stale

- Each skill now has a `skill.json` with the package version and a `sha256` of its files.
- `npx payload-markdown skill check` exits non-zero when an installed skill is outdated, unversioned (copied by hand before this release) or edited locally, so CI can flag drift.
- `markdownGuide` now lists the package version and the current skill hashes. The skill tells agents to compare them, or to run `skill check`, and to suggest an update when they differ.

Copies installed by hand with `cp -r` have no `skill.json` and report as unversioned; run `npx payload-markdown skill install` once to replace them.

The skill's own validation commands now point at the installed location (`.claude/skills/payload-markdown/scripts/…` or `.agents/skills/payload-markdown/scripts/…`).

### About 1.7.1

- `v1.7.1` was tagged, but its release stopped part-way: only `payload-markdown@1.7.1` reached npm while the new package name was being set up, and `@valkyrianlabs/payload-markdown` stayed at 1.7.0.
- 1.7.2 contains the same changes and is the first release published under both names at once. Install 1.7.2 or later.

<!-- vl-release:entry version=1.7.0 -->
## 1.7.0 — AI Agents Manage Your Content over MCP

_Released 2026-10-05_

Connect Claude, Cursor or any MCP client to your Payload app and ask for content changes in plain language. Agents read your pages, write payload-markdown with the directives, themes, icons and code languages your site actually has, validate it with your renderer, and save drafts for you to review.

### AI agents over MCP

- New `@valkyrianlabs/payload-markdown/mcp` export for Payload's official `@payloadcms/plugin-mcp`: wrap its options in `withPayloadMarkdownMcp()` to register `markdownGuide`, `markdownRead`, `markdownValidate`, `markdownWrite`, `markdownPublish` and the `markdownEditDocument` prompt.
- Writes are validated with the site renderer first, saved as drafts by default, address markdown blocks by id, support inserting and removing blocks, and refuse stale or locked documents.
- Tools run as the API key's user under Payload access control and honor the key's per-collection `Find` / `Update` permissions.
- The same operations are exported as plain functions for custom agents and in-admin chats.
- The agent skill gained an MCP content workflow and a short setup note.

See the new AI Agents section of the docs to set it up in four steps.

### Upgrading

- `zod` is now a dependency (`^3.25.0 || ^4.0.0`).
- Adding `mcpPlugin` to a config that relies on Payload's implicit `users` collection requires defining `users` explicitly (see Troubleshooting).

### Releases

Releases are now cut with vl-release: the npm tarball, release notes and `SHA256SUMS` are attached to each GitHub release, and the published package is the exact, validated tarball.
