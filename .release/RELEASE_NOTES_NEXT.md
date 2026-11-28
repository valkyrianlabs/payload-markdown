# Reference tables: docs-table and entry

Reference documentation (options, config keys, commands, exit codes, paths, support matrices, glossaries) gets a structured primitive. The new syntax is additive: existing content renders as before, except Markdown where a closing `:::` sat directly under a table row or a list item, which now closes its directive instead of being swallowed (see [A friendlier grammar](#a-friendlier-grammar)).

#### `docs-table`: an ordinary pipe table, upgraded

Put `::docs-table[Caption]{…}` on the line above an existing pipe table (a blank line between is fine). The table still reads as a table on GitHub; the rendered version gets a caption, a stable anchor per row, typed columns and, for dotted names, a tree:

```md
::docs-table[Preview settings]{kind="fields"}
| Key | Default | Meaning |
| --- | --- | --- |
| `preview.max_render_pixels` | `64000000` | Largest image the server renders. |
| `preview.media.remote` | `hydrate` | How HTTP lanes read a remote file. |
```

The container form `:::docs-table … :::` holds the table plus `:::entry` blocks. An entry with the same name as a row joins it: its attributes add fields and its body (lists, code, callouts, anything) becomes the row's expandable detail. Entries can also be the only source of rows, and nest for command trees:

```md
:::docs-table[vh vault recovery]{kind="commands" expand="1"}

:::entry[recovery set]{args="<vault>" perm="vault.manage"}
Change a vault's file-recovery settings.

:::entry[--mode]{type="off|local-snapshots|provider-versioning"}
Recovery mode.
:::

:::

:::
```

- **Layouts:** `table` (default), `tree` (indented rows with depth guides and disclosure buttons, `expand="all|none|N"`) and `list` (stacked blocks). A container narrower than 36rem stacks rows into blocks with each value beside its label (`stack="never"` keeps the table).
- **Details:** an entry's body is a detail row under its row, collapsed by default; `details="open"` on the table, or `open` / `open="false"` on an entry, changes that. `summary="…"` on an entry is its summary when the body has no first paragraph.
- **Interactive, and readable without JavaScript:** `MarkdownRenderer`'s client component toggles rows and details, adds expand all / collapse all, a filter box (`filter`, or `filter="Placeholder…"`) that matches names and summaries, keeps ancestors visible and announces the count, a copy-link button on every row, and opens, scrolls to and focuses the row named in the URL fragment (also inside a tab). Everything is a real `<table>` with row and column headers, explicit table roles (so the stacked layout keeps its semantics) and `<button aria-expanded aria-controls>` controls. Without scripting and in print every row and detail is shown and the controls are hidden. Pages that render with `renderMarkdown()` and mount neither the stylesheet nor `MarkdownRendererClient` should use `details="open"` and the default `expand` for fully static output.
- **Typed fields:** names as code with their anchor, types as chips (alternatives split on `|`; a type cannot contain a literal `|`), defaults as code, `since`, `deprecated` and `required` as badges, `args` after the name, `yes`/`no`/`partial` as marks in `matrix` tables; other fields become a column when listed in `columns`, otherwise a labelled line in the detail. A `<placeholder>` written without code in a name cell stays literal, so `set <vault>` joins `:::entry[set <vault>]`.
- **Ids:** `<caption>-<path>`, for example `preview-settings-preview-media-remote`, unique per page and never dependent on row order. `#id` on a table or an entry is slugged the same way and starts with a letter, so an id cannot clobber page globals such as `__next_f`.
- **`:::entry` on its own** is a single reference block (one endpoint, one function).
- **Design, themes and palettes:** a framed table with a caption bar, a sticky header when `--pmd-docs-max-height` makes it a scroll context, hover, target and focus states, in both colour schemes. Theme groups `docsTable` (`default`, `panel`, `muted`, `glass`, `plain`) and `entry` (`default`, `muted`, `glass`, `plain`), exported from the root as `DEFAULT_DOCS_TABLE_THEMES` and `DEFAULT_ENTRY_THEMES`; `dense`, `striped`, `palette="…"`; optional tokens `--pmd-docs-rule`, `--pmd-docs-head-bg`, `--pmd-docs-hover`, `--pmd-docs-stripe`, `--pmd-docs-guide`, `--pmd-docs-indent`, `--pmd-docs-max-height` and `--pmd-docs-scroll-margin`; hooks `data-directive="docs-table"`, `vl-md-docs-table`, `vl-md-entry`.

#### Kinds and presets

`kind` picks default columns, header names (`Meaning` is the summary), field rendering and layout: `options`, `params`, `fields`, `commands`, `returns`, `errors`, `exit-codes`, `env`, `paths`, `matrix`, `problems`, `terms`, and `generic` (the default). Sites change or add kinds in config, layered like themes; row kinds can follow name prefixes (`entryKinds: [{ kind: 'option', prefix: '-' }]`):

```ts
payloadMarkdown({
  docs: { kinds: { options: { fields: { summary: { label: 'What it does' } } } } },
  directives: { presets: { flags: { use: 'docs-table', attributes: { kind: 'options' } } } },
})
```

A preset gives a short name (`:::flags`, `::flags`) that the renderer, the editor's linter, completions and close labels accept wherever the base directive is. `docs` and `directives` are also accepted per collection and on `renderMarkdown`. Invalid presets are reported once per render with the new diagnostic source `config`.

#### Source bindings (syntax)

`from`, `keep`, `omit` and `complete` on `docs-table`, `fact` on `entry`, and a column headed `fact` prepare tables for `pmdocs facts`. They are optional; the renderer only checks their syntax (`invalid-binding`) and passes them on in `entries`. It never reads facts, the page content stays what the author wrote, and the `fact` column is not rendered. Synthetic tree parents are never bound; bound rows that share a key are `duplicate-key`.

#### A friendlier grammar

In CommonMark a line directly under a table row is another row, and a line directly under a list item continues it. So a `:::` (or `:::entry[…]`) written right after the last row never closed its directive. Now a whole-line container marker at column 0 that Markdown would swallow this way, as a table row or as a lazy continuation of a list item or blockquote paragraph, ends that table, list or blockquote and takes effect, exactly as if a blank line preceded it. This applies to every container directive, in the renderer, the editor's linter and close labels alike. Markers inside a cell, indented under a list item, after `>` or in code are unchanged and still reported. Only input that was reported as broken before (`nested-directive-marker`, usually with `unclosed-directive`) renders differently.

#### Structured output and diagnostics

- `renderMarkdownDocument` and `renderMarkdown` return `entries` (type `DocEntry` from `payload-markdown/render`): id, name, path, depth, kind, binding key, fields as authored, comparable values, summary, binding, parent and table, in document order.
- New diagnostics with stable codes, reported identically by the renderer and the editor: `docs-table-no-table`, `docs-table-multiple-tables`, `duplicate-entry`, `entry-field-conflict`, `unknown-kind`, `unknown-column`, `invalid-binding`, `entry-outside-table-with-children`, `docs-table-too-deep` (trees are capped at 16 levels), `duplicate-key` and `invalid-id` as warnings; `entry-unmatched` (an entry that matches no row) and `entry-attribute-typo` (`kidn=` for `kind=`) as `info`, which never fail a strict check. The editor linter now also carries `info` severity.
- `directive-spec.json` gains the two directives (`docs-table` is listed once, as a container, with `forms` and `leaf` describing its one-line form; `entry` has `openAttributes`), the kinds, the row, id and binding rules, and `notes`: readers must ignore keys, attribute `format` values and optional fields they do not know. `getDirectiveSpec({ docs, directives })` includes a site's kinds and presets.
- New package export `payload-markdown/docs-table-vectors.json`: Markdown inputs with the tables, rows, bindings, cell values, entries and diagnostics the renderer extracts, for tools that read the same syntax.

#### Agents

`markdownGuide` shows reference-table examples, and the bundled skills explain when to use reference tables and to bind only what the source knows. The skills' `check_payload_markdown_doc.py` understands the new spec fields, presets and the grammar change, checks reference tables line by line (one-line form without a table, unknown kinds, bindings, ids), prints findings with the renderer's codes (`--json`), and is tested against every docs-table vector. It no longer reports boolean attribute values, which the renderer accepts.

#### Packaging

`styles.css` is compiled from its SCSS source (`pnpm build:styles`); the empty `index.css.map` and its `sourceMappingURL` comment are gone. The rules for existing directives are unchanged.
