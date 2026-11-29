---
title: Reference Tables
navTitle: Reference Tables
description: Document options, config keys, commands, fields, errors and terms with docs-table and entry, with stable anchors, typed values and three layouts.
order: 265
status: published
tags:
  - directives
  - reference
  - docs-table
  - entry
---

# Reference Tables

`:::docs-table` and `:::entry` turn reference material (command-line options, configuration keys, commands, API parameters, error codes, paths, support matrices, glossaries) into tables with a stable anchor per row, typed values, collapsible details and nested rows. The source stays ordinary Markdown: a wrapped pipe table still reads as a table on GitHub and in plain text.

:::toc[On this page]{depth="3" theme="compact"}
:::

## Three Ways to Write Rows

### A pipe table with the one-line form

Put `::docs-table` on the line above an existing pipe table. Nothing closes it: it applies to the next table, with or without a blank line between them.

```md
::docs-table[orbit push]{kind="options"}
| Option | Type | Default | Summary |
| --- | --- | --- | --- |
| `--remote` | `string` | `origin` | Remote to push to. |
| `--format` | `table\|json\|yaml` | `table` | Output format of the summary. |
| `--dry-run` | `flag` | | Print what would be sent without sending it. |
```

The first column is the entry's name. The other headers map to fields through the kind (`Meaning`, `Description` and `Summary` are all the summary), case-insensitively; any other header becomes a field named after it.

### Entry blocks

Write `:::entry` blocks inside `:::docs-table` when a row needs more than one line. The first paragraph is the summary; everything after it (lists, code, callouts) is the row's detail, shown under the row. Nested entries are child rows.

````md
:::docs-table[orbit commands]{kind="commands"}

:::entry[remote add]{args="<name> <url>"}
Add a remote and fetch its index.

:::entry[--mirror]{type="flag" since="2.1"}
Make this replica an exact copy of the remote.

Files that exist only here are deleted on the next sync.
:::

:::

:::
````

### Both, joined by name

Keep the pipe table as the brief list and add an `:::entry` with the same name for the detail. Its attributes add fields and its body becomes the row's detail. Names compare as plain text, so `` `69` `` in a cell and `[69]` on an entry are the same row, and so are `set <remote>` in a cell and `:::entry[set <remote>]`.

````md
:::docs-table[orbit exit codes]{kind="exit-codes"}

| Code | Meaning |
| --- | --- |
| `65` | A damaged or incomplete transfer. |
| `69` | The remote is read-only. |

:::entry[69]
Applies to `push` and `rm`. Pulling from a read-only remote still works.
:::

:::
````

An entry that matches no row is still added as a new row, with an `entry-unmatched` hint (info) so a typo in the name is visible. A field stated in both places with different values is `entry-field-conflict`, and the table cell wins.

:::callout[Closing markers]{variant="tip"}
A `:::` or `:::entry[…]` written directly after the last table row, or directly after a list item, closes the table or opens the entry as you would expect. Strict CommonMark would read it as another row or as part of the list item; payload-markdown ends the table or list there instead.
:::

## Attributes

::docs-table[docs-table attributes]{kind="options" #docs-table-attributes}
| Attribute | Type | Default | Summary |
| --- | --- | --- | --- |
| `[Caption]` | `text` | | Shown above the table; also the prefix of the row ids. |
| `kind` | `string` | `generic` | Preset of columns, header aliases and field rendering (see below). |
| `layout` | `table\|tree\|list` | the kind's | How rows are laid out. |
| `columns` | `string` | | Comma-separated field keys to show, in order; `name` always comes first. |
| `tree` | `string` | the kind's | Separator that builds a hierarchy from names (`.` or `/`); missing parents are created. |
| `expand` | `all\|none\|N` | `all` | In the `tree` layout, rows deeper than N start collapsed. |
| `details` | `closed\|open` | `closed` | Whether detail rows start collapsed or expanded. |
| `filter` | `flag\|text` | | Adds a filter box; a value is its placeholder. |
| `stack` | `auto\|never` | `auto` | `auto` stacks rows into blocks in a narrow container. |
| `dense` | `flag` | | Tighter rows. |
| `striped` | `flag` | | Alternate row backgrounds. |
| `theme` | `string` | `default` | `default`, `panel`, `muted`, `glass` or `plain`. |
| `palette` | `string` | | Colour palette, as on other directives. |
| `#id` | `id` | | Wrapper id and row-id prefix. |
| `from`, `keep`, `omit`, `complete` | `string` | | Source bindings (see [Source bindings](#source-bindings)). |

::docs-table[entry attributes]{kind="options" #entry-attributes}
| Attribute | Type | Summary |
| --- | --- | --- |
| `[Name]` | `text` | The entry's name. `<…>` is kept literally (`[set <remote>]`). |
| `kind` | `string` | The row's kind (`data-kind`); on a standalone entry, the kind whose fields it uses. |
| `open` | `flag` | Starts this row's detail expanded (`open="false"` collapses it under `details="open"`). |
| `summary` | `text` | The summary when the body does not start with a paragraph. |
| `#id` | `id` | Overrides the row id. |
| `fact` | `string` | Explicit source binding. |
| `theme`, `palette` | `string` | Standalone entries and list blocks. |
| anything else | `text` | A field: `type`, `default`, `required`, `since`, `deprecated`, `aliases`, `args`, or your own (`perm`, `env`, …). |

Unknown attributes on `entry` are fields, never warnings. An attribute one edit away from a reserved one (`kidn`, `fcat`) gets an `entry-attribute-typo` hint.

## Layouts

- `table` (the default of most kinds): one row per entry, details expand under their row.
- `tree`: indented rows with a disclosure button per parent and guides for depth. `expand="1"` shows the first two levels.
- `list`: one block per entry, with the name and badges on a line, typed fields as labelled lines and the body below. Used by `problems` and `terms`.

Every layout stacks when its container is narrower than 36rem: each row becomes a block with its values under their column labels, so nothing scrolls sideways. `stack="never"` keeps the table.

## Kinds

A kind is data: default columns, header aliases, how each field renders and the default layout. `generic` keeps the columns exactly as authored.

::docs-table[Built-in kinds]{kind="generic" #built-in-kinds}
| Kind | Default columns | Layout | Notes |
| --- | --- | --- | --- |
| `options` | name, type, default, summary | table | Command-line options and flags. |
| `params` | name, type, required, summary | table | Positional and API parameters. |
| `fields` | name, type, default, summary | tree | Configuration keys, nested by `.`. |
| `commands` | name, summary | tree | `args` shows after the name; names starting with `-` are options. |
| `returns` | name, summary | table | Return values. |
| `errors` | name, summary | table | Error codes. |
| `exit-codes` | name, summary | table | Process exit codes. |
| `env` | name, default, summary | table | Environment variables. |
| `paths` | name, owner, mode, summary | tree | Files and directories, nested by `/`. |
| `matrix` | name, then the headers | table | `yes`, `no` and `partial` become labelled marks. |
| `problems` | name, cause, fix | list | Symptoms with their cause and fix. |
| `terms` | name, summary | list | Glossary terms. |
| `generic` | as authored | table | The default. |

Default columns apply to tables made only of entries; a pipe table's own headers always win.

## Typed Fields

| Field | Renders as |
| --- | --- |
| `type` | Chips, one per alternative split on `\|`; a chip that names another row links to it |
| `default`, `shipped`, `aliases`, `args` | Code |
| `required` | A Yes/No mark in a column, a badge beside the name otherwise |
| `since`, `deprecated` | Badges beside the name (a deprecated name is struck through) |
| anything else | Markdown; a labelled line in the detail when it is not a column |

A type cannot contain a literal `|`: in a cell, GFM consumes `\|`, so every `|` separates alternatives.

## Anchors and Deep Links

Every row gets an id from its caption and its path, never from its position: `orbit push` → `--format` is `#orbit-push-format`. Reordering rows never breaks a link. `#id` on the table changes the prefix, and `#id` on an entry replaces the row's id; both are slugged (lowercase letters, digits and `-`, starting with a letter) so an id can never clash with a page global. An override that had to change is reported as `invalid-id`.

Opening a URL with a row's fragment expands its ancestors, opens its detail (and the tab or `<details>` around it), scrolls to it and focuses it. The row name is a permalink, and a copy-link button appears beside it.

`renderMarkdownDocument` returns every row in `entries` (id, name, path, depth, kind, fields, summary, table), the contract tools such as pmdocs build on. See [API Reference](/reference/api#reference-entries).

## Collapsed Rows Need the Client Component

With `expand` below `all`, or with detail rows (collapsed by default), some rows are server-rendered `hidden`. Like tabs, toggling them needs the stylesheet and `MarkdownRendererClient`, which `MarkdownRenderer` mounts for you. Without scripting, and when printing, the stylesheet shows every row and drops the buttons, so the content is always readable.

If you render with `renderMarkdown()` or `renderMarkdownDocument()` and do not load the stylesheet or mount the client component, use `details="open"` and the default `expand`: the output is then fully static, with nothing hidden.

## Standalone Entries

An `:::entry` outside a table is a reference block of its own: name, badges, typed fields and body. It covers the one-endpoint or one-function case.

````md
:::entry[GET /v1/replicas/{id}]{kind="endpoint" perm="replicas.read" since="2.0"}
Returns one replica with its remotes and quota.

Responds with `404` when the replica does not exist.
:::
````

Child entries need a table: an entry with nested entries outside `:::docs-table` is reported (`entry-outside-table-with-children`).

## Kinds and Presets in Config

Sites add kinds, or change built-in ones field by field, with `docs.kinds`, and define short directive names with `directives.presets`:

```ts
payloadMarkdown({
  docs: {
    kinds: {
      permissions: {
        columns: ['name', 'scope', 'summary'],
        description: 'Permissions and what they allow.',
        entry: 'permission',
        fields: { scope: { aliases: ['applies to'], label: 'Scope', render: 'code' } },
      },
    },
  },
  directives: {
    presets: {
      flags: { use: 'docs-table', attributes: { kind: 'options' } },
    },
  },
})
```

`:::flags[…]` then reads as `:::docs-table[…]{kind="options"}` in the renderer, the editor and the linter. Row kinds can follow names with `entryKinds: [{ kind: 'option', prefix: '-' }]`. See [Plugin Configuration](/configuration/plugin-config#reference-tables).

## Theming

The wrapper carries `data-directive="docs-table"`, `data-kind`, `data-layout` and the class `vl-md-docs-table`; rows carry `data-entry`, `data-depth`, `data-kind` and `data-parent`. Theme groups are `docsTable` and `entry`, configured like every other group (see [Directive Themes](/configuration/directive-themes)). The stylesheet reads these optional tokens:

| Token | Purpose |
| --- | --- |
| `--pmd-docs-rule` | Frame and row rules |
| `--pmd-docs-head-bg` | Header row background |
| `--pmd-docs-hover`, `--pmd-docs-stripe` | Row hover and stripe backgrounds |
| `--pmd-docs-guide`, `--pmd-docs-indent` | Tree guides and indentation step |
| `--pmd-docs-max-height` | Makes the table a scroll context; the header then sticks |
| `--pmd-docs-scroll-margin` | Space kept above a row scrolled to from a link |

The accent follows `--pmd-accent`, like links.

## Source Bindings

`from`, `keep`, `omit` and `complete` on `docs-table`, a column headed `fact`, and `fact` on an entry are optional source bindings: they name the facts in your code (a CLI registry, a config struct) a row documents. The renderer only validates their syntax (`invalid-binding`), hides the `fact` column and passes the ids on in `entries`; the page content stays exactly what you wrote. The native `pmdocs facts` commands check bound rows against a fresh extraction from the source.

```md
::docs-table[orbit push]{kind="options" from="cli:push"}
| Option | Type | Default | Summary |
| --- | --- | --- | --- |
| `--parallel` | `integer` | `4` | Concurrent uploads. |
```

Write the table where it belongs in the page and bind only what the source knows: unbound rows and blank cells are fine. In a table with `from`, every row binds to `from` plus its key unless it has a `fact` of its own, so a row the source does not have is reported by `pmdocs facts check`. Mark a row you add on purpose with a `fact` of `-` (a `fact` cell, or `fact="-"` on an entry): it is never bound. Rows without a `fact` that share a key are `duplicate-key`; give one an explicit `fact`.

## Diagnostics

`docs-table-no-table`, `docs-table-multiple-tables`, `duplicate-entry`, `entry-field-conflict`, `unknown-kind`, `unknown-column`, `invalid-binding`, `entry-outside-table-with-children`, `docs-table-too-deep` (more than 16 levels), `duplicate-key` and `invalid-id` are warnings; `entry-unmatched` and `entry-attribute-typo` are info hints. The editor linter reports the same codes on the same lines.
