---
title: Entry Index
navTitle: Index
description: Generate an index of the reference entries on a page with :::index, filtered by kind, version or deprecation.
order: 267
status: published
tags:
  - directives
  - index
  - reference
---

# Entry Index

`:::index` lists the reference entries of the page, the rows of every [`docs-table`](/directives/reference-tables) and every standalone `:::entry`, as a generated index: all commands, all configuration keys, everything deprecated, everything added in a release. Each item links to its entry's row and shows the summary beside the name.

````md
:::index{kind="command"}
:::

:::index[Deprecated]{deprecated}
:::

:::index[New in 1.28]{since="1.28" sort="name"}
:::
````

Like `:::toc`, the block is closed right after its marker. The index of this page's attribute options:

:::index{kind="option"}
:::

## Attributes

::docs-table[index attributes]{kind="options" #index-attributes}
| Attribute | Type | Default | Summary |
| --- | --- | --- | --- |
| `kind` | `string` | every kind | Entry kinds to list, comma-separated (`command`, `option`, `field`, …). |
| `since` | `string` | | Lists entries whose `since` field equals the value. |
| `deprecated` | `flag` | | Lists entries that have a `deprecated` field. |
| `sort` | `source\|name` | `source` | Document order, or by name. |
| `[Label]` | `text` | | Label above the list; without one the block has no visible title. |
| `title` | `text` | | The same label, as an attribute. |
| `theme` | `string` | `default` | Theme from the `index` group. |
| `palette` | `palette` | | Colour palette for the links (see [Palettes](/configuration/palettes)). |
| `#id` | `id` | | Element id of the block. |

## Selecting Entries

- `kind` matches an entry's kind, as `entries[].kind` and the row's `data-kind` show it: `command` and `option` rows of a `commands` table, `field` rows of a `fields` table, an `:::entry{kind="command"}`. A table kind name stands for its row kind, so `kind="fields"` is `kind="field"`.
- `since="1.28"` keeps entries whose `since` field (a column, an attribute, or a `:since[…]` role in the entry) is exactly that value.
- `deprecated` keeps entries whose `deprecated` field says something: a blank cell, the kind's empty mark (`—`) or `false` does not count.
- Filters combine: `:::index{kind="option" deprecated}` lists deprecated options.
- Synthetic tree parents (rows a `tree` table creates for a name it implies) are left out.

The index is built after every table and entry on the page, so it may come before them, and its links use the final row ids, including `#id` overrides and `-1` suffixes.

The index covers the current page only; listing the entries of a whole docs set needs the host and is planned for pmdocs.

## Output

```html
<nav data-directive="index" data-theme="default" aria-label="Index" class="not-prose vl-md-index …">
  <ul class="vl-md-index-list" role="list">
    <li class="vl-md-index-item" data-kind="command">
      <a class="vl-md-index-link" href="#orbit-commands-sync"><code>sync</code></a> — <span class="vl-md-index-summary">Sync now.</span>
    </li>
  </ul>
</nav>
```

When the matches come from more than one table, they are grouped under each table's caption (`vl-md-index-group`, with the caption in `vl-md-index-group-title`); standalone entries form one group without a caption. Groups stay in the order they first appear on the page; with `sort="name"` the items of each group are sorted on their own. Summaries show as plain text: inline Markdown and roles such as `:since[2.4]` or `:kbd[Ctrl+C]` read as their text. An index that matches nothing renders a muted `No entries.` line.

## Themes

Built-in `index` themes:

- `default`
- `panel`
- `muted`

## Diagnostics

- `index-has-content` (warning): authored content inside the block; it renders after the list. Close `:::index` with `:::` on the next line.
- `index-empty` (info): nothing on the page matches. Info never fails a strict check.
- An unsupported `sort` falls back to `source` with a warning; `invalid-id` as on other blocks.

The editor linter and the skills' checker report `index-has-content` on the same line as the renderer. `index-empty` depends on every entry of the page and is reported by the renderer only.
