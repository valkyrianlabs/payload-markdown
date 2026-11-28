---
title: Callout
navTitle: Callout
description: Use callouts for emphasized notes, warnings, tips, and status messages.
order: 210
status: published
tags:
  - directives
  - callout
---

# Callout

Use `:::callout` for emphasized notes, warnings, tips, and status messages.

```md
:::callout[Read this first]{
  variant="warning"
  theme="soft"
}
Content stays Markdown.
:::
```

## Attributes

::docs-table[callout attributes]{kind="options" #callout-attributes}
| Attribute | Type | Default | Summary |
| --- | --- | --- | --- |
| `[Label]` | `text` | | Optional title displayed above the body, preferred for new Markdown. |
| `variant` | `note\|info\|tip\|warning\|danger\|success` | `note` | Meaning of the callout, which sets its colour and default icon. |
| `theme` | `string` | `soft` | Callout theme name. |
| `title` | `text` | | Optional title retained for existing Markdown. |
| `icon` | `icon` | | Local icon reference such as `@fa-duotone/triangle-exclamation`, optionally with its own palette: `@fa-duotone/triangle-exclamation palette=amber`. |
| `palette` | `palette` | | Colour palette for the callout's surface, border, links and icon (see [Palettes](/configuration/palettes)). |
| `iconPalette` | `palette` | | Palette for the icon when it sets none. |

Unknown variants fall back to `note` and produce a non-fatal diagnostic where diagnostics are available.

Existing `title=""` content remains valid. If `[Label]` and `title` are both present, `[Label]` is used. Differing values produce a non-fatal diagnostic.

## Markdown Content

Callouts support nested Markdown:

````md
:::callout[Use the server renderer]{variant="tip"}
Render fields with:

```tsx
<MarkdownRenderer markdown={post.content} />
```
:::
````

## Variants

Use variants semantically:

- `note`: neutral supporting context
- `info`: explanatory context
- `tip`: recommended usage or helpful shortcut
- `warning`: important caveat
- `danger`: destructive or breaking behavior
- `success`: confirmation or completed state

## Themes

Built-in callout themes:

- `soft`
- `solid`
- `glass`

Register custom callout themes in config:

```ts
payloadMarkdown({
  themes: {
    callout: {
      items: [
        {
          name: 'blueprint',
          classes: 'rounded-xl border border-cyan-400/40 bg-cyan-950/30 px-4 py-3',
        },
      ],
    },
  },
})
```

Then select it in Markdown:

```md
:::callout[Blueprint]{
  variant="info"
  theme="blueprint"
}
This callout uses a source-defined theme.
:::
```
