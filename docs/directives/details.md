---
title: Details
navTitle: Details
description: Use native disclosure blocks for optional or advanced content.
order: 220
status: published
tags:
  - directives
  - details
---

# Details

Use `:::details` for optional or advanced content. It renders native `<details>` and `<summary>` markup.

```md
:::details[Advanced notes]{
  theme="glass"
  open="true"
}
These steps are only needed when running from source.
:::
```

## Attributes

::docs-table[details attributes]{kind="options" #details-attributes}
| Attribute | Type | Default | Summary |
| --- | --- | --- | --- |
| `[Label]` | `text` | `Details` | Summary text, preferred for new Markdown. |
| `title` | `text` | `Details` | Summary text retained for existing Markdown. |
| `open` | `boolean` | `false` | Use `open="true"` to render initially open. |
| `theme` | `string` | `default` | Details theme name. |
| `palette` | `palette` | | Colour palette for the surface, border and links (see [Palettes](/configuration/palettes)). |

## Native Behavior

The directive uses browser-native disclosure behavior. It does not require client-side hydration.

## Markdown Content

````md
:::details[Install from source]
1. Clone the repository.
2. Install dependencies.
3. Run:

```bash
pnpm build
```
:::
````

## Good Uses

- migration notes that only apply to older versions
- advanced configuration branches
- long generated examples
- caveats that should be available without interrupting a quick-start flow

## Themes

Built-in details themes:

- `default`
- `muted`
- `glass`
