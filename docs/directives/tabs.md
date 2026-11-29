---
title: Tabs
navTitle: Tabs
description: Use tabs for package-manager examples, comparisons, and compact server-rendered content groups.
order: 260
status: published
tags:
  - directives
  - tabs
---

# Tabs

Use `:::tabs` with child `:::tab` directives for package-manager examples, feature comparisons, and compact docs sections.

````md
:::tabs{
  default="pnpm"
  theme="glass"
}

:::tab[pnpm]{value="pnpm"}
```bash
pnpm add payload-markdown
```
:::

:::tab[npm]{value="npm"}
```bash
npm install payload-markdown
```
:::

:::
````

## `:::tabs`

::docs-table[tabs attributes]{kind="options" #tabs-attributes}
| Attribute | Type | Default | Summary |
| --- | --- | --- | --- |
| `default` | `string` | first tab | Selected tab value on first render. |
| `theme` | `string` | `default` | Tabs container theme. |
| `palette` | `palette` | | Colour palette for the surface, border and links (see [Palettes](/configuration/palettes)). |
| `tabTheme` | `string` | | Default child tab panel theme. |
| `sync` | `string` | | Key shared by tab sets that switch together (see [Synced Tabs](#synced-tabs)). |

When `default` is missing or does not match a child tab value, the first tab is selected.

## `:::tab`

::docs-table[tab attributes]{kind="options" #tab-attributes}
| Attribute | Type | Default | Summary |
| --- | --- | --- | --- |
| `[Label]` | `text` | | Visible tab label, preferred for new Markdown. |
| `label` | `text` | | Visible tab label retained for existing Markdown. |
| `value` | `string` | from the label | Stable tab identity. |
| `theme` | `string` | | Tab panel theme. |
| `disabled` | `flag` | | Optional disabled trigger state. |

If `value` is missing, the renderer derives one from `[Label]` or `label`. If both are missing, it generates a safe fallback.

## Nested Markdown

Tab panels support normal Markdown, code fences, and nested directives:

````md
:::tabs{default="install"}

:::tab[Install]{value="install"}
```bash
pnpm add payload-markdown
```
:::

:::tab[Notes]{value="notes"}
:::callout[Portable content]{variant="tip"}
Tabs still store as plain Markdown directives.
:::
:::

:::
````

## Duplicate Values

Duplicate tab values are slugged and made unique in rendered output, but diagnostics warn when duplicates are found. Use stable explicit values when tabs appear in long-lived docs:

```md
:::tab[pnpm]{value="pnpm"}
```

## Disabled Tabs

Use `disabled` when a tab should render but not be selectable:

```md
:::tab[Coming soon]{value="soon" disabled}
Content can stay in source while the trigger is disabled.
:::
```

`disabled="false"` keeps the tab enabled.

## Interactivity And Accessibility

Tabs render accessible server HTML with `role="tablist"`, `role="tab"`, and `role="tabpanel"`.

The renderer progressively enhances tabs on the client:

- clicking a trigger switches panels
- arrow keys move between triggers
- Home and End jump to the first and last triggers
- Enter and Space activate a focused trigger

There is no URL hash for tabs. Tab sets that share a `sync` key switch together and remember the reader's choice (below).

## Synced Tabs

Give tab sets that offer the same choice the same `sync` key. Picking a tab in one switches every other set on the page with that key, and the choice is remembered for the next visit:

````md
:::tabs{sync="os"}

:::tab[Linux]{value="linux"}
```bash
sudo apt install orbit
```
:::

:::tab[macOS]{value="macos"}
```bash
brew install orbit
```
:::

:::

Later on the same page:

:::tabs{sync="os"}

:::tab[Linux]{value="linux"}
Config lives in `/etc/orbit/orbit.toml`.
:::

:::tab[macOS]{value="macos"}
Config lives in `~/Library/Application Support/orbit/orbit.toml`.
:::

:::
````

- Sets match by tab `value`, so use the same values in every set with the key. A set without a tab of that value, or whose tab of that value is `disabled`, keeps its current tab.
- Every renderer on the page takes part, so separate Markdown blocks with the same key switch together too.
- The choice is stored in the browser's `localStorage` under `payload-markdown:tabs-sync:<key>` and applied when the page loads. When storage is unavailable the sets still switch together; the choice is just not kept.
- Switching sets above the one the reader clicked keeps the clicked tab where it was on screen, so the page does not jump.
- Without JavaScript each set shows its own `default`, as an unsynced set does.

An empty or bare `sync` (`sync=""`, `{sync}`) is reported as `invalid-tabs-sync` and ignored.

## Themes

Built-in tabs container themes:

- `default`
- `muted`
- `glass`
- `underline`
- `pills`

Built-in tab panel themes:

- `default`
- `muted`
- `glass`
