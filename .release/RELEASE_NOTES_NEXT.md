# Reference tables: docs-table and entry

Reference documentation (options, config keys, commands, exit codes, paths, support matrices) gets a structured primitive. Existing content renders byte for byte as before; the new syntax is additive.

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
:::docs-table[vh vault recovery]{kind="commands" layout="tree" expand="1"}

:::entry[recovery set]{args="<vault>" perm="vault.manage"}
Change a vault's file-recovery settings.

:::entry[--mode]{type="off|local-snapshots|provider-versioning"}
Recovery mode.
:::

:::

:::
```

- **Layouts:** `table` (default), `tree` (indented rows with disclosure buttons, `expand="all|none|N"`) and `list` (stacked blocks). A narrow container stacks table and tree rows (`stack="never"` keeps the table).
- **Accessible, readable without JavaScript:** a real `<table>` with `<caption>`, column and row headers and `<button aria-expanded aria-controls>` controls. Collapsed rows and details are shown when scripting is off and when printing (needs `payload-markdown/styles.css`, which `MarkdownRenderer` already imports).
- **Typed fields:** names as code with their anchor, types as chips (enums split on `|`), defaults as code, `since`, `deprecated` and `required` as badges, `args` after the name; other fields become a column when listed in `columns`, otherwise a labelled line in the detail.
- **Ids:** `<caption>-<path>`, for example `preview-settings-preview-media-remote`, unique per page; `#id` overrides on the table and on entries.
- **`:::entry` on its own** is a single reference block (one endpoint, one function).
- **Themes and palettes:** new theme groups `docsTable` (`default`, `panel`, `muted`, `glass`) and `entry` (`default`, `muted`, `glass`, `plain`), `dense`, `striped`, `palette="…"`; hooks `data-directive="docs-table"`, `vl-md-docs-table`, `vl-md-entry`.

#### Kinds and presets

`kind` picks default columns, header names (`Meaning` is the summary), field rendering and layout: `options`, `params`, `fields`, `commands`, `returns`, `errors`, `exit-codes`, `env`, `paths`, `matrix`, `problems`, `terms`, and `generic` (the default). Sites change or add kinds in config, layered like themes:

```ts
payloadMarkdown({
  docs: { kinds: { options: { fields: { summary: { label: 'What it does' } } } } },
  directives: { presets: { flags: { use: 'docs-table', attributes: { kind: 'options' } } } },
})
```

A preset gives a short name (`:::flags`, `::flags`) that the renderer, the editor's linter, completions and close labels accept wherever the base directive is. `docs` and `directives` are also accepted per collection and on `renderMarkdown`.

#### Source bindings (syntax)

`from`, `keep`, `omit` and `complete` on `docs-table`, `fact` on `entry`, and a column headed `fact` prepare tables for `pmdocs facts`. The renderer only checks their syntax (`invalid-binding`) and passes them on; it never reads facts, and the `fact` column is not rendered.

#### Structured output and diagnostics

- `renderMarkdownDocument` and `renderMarkdown` return `entries` (type `DocEntry` from `payload-markdown/render`): id, name, path, depth, kind, fields as authored, comparable values, summary, binding and table, in document order.
- New diagnostics with stable codes, reported identically by the renderer and the editor: `docs-table-no-table`, `docs-table-multiple-tables`, `duplicate-entry`, `entry-field-conflict`, `unknown-kind`, `unknown-column`, `invalid-binding`, `entry-outside-table-with-children`.
- `directive-spec.json` gains the two directives (`docs-table` is listed once, as a container, with `forms` and `leaf` describing its one-line form), the kinds, the binding grammar and the comparison rules. `getDirectiveSpec({ docs, directives })` includes a site's kinds and presets.
- New package export `payload-markdown/docs-table-vectors.json`: Markdown inputs with the tables, rows, bindings, cell values, entries and diagnostics the renderer extracts, for tools that read the same syntax.
