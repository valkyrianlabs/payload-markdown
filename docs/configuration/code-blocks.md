---
title: Code Blocks
navTitle: Code Blocks
description: Configure Shiki-powered fenced code rendering, languages, themes, line numbers and full-bleed code, and use fence meta for titles, line marks and terminal sessions.
order: 130
status: published
tags:
  - configuration
  - code
  - shiki
---

# Code Blocks

Fenced code blocks are rendered with Shiki during the Markdown compile pipeline. The browser receives finished HTML and does not need a client-side syntax highlighter.

:::toc[On this page]{depth="3" theme="compact"}
:::

## Preferred Code Config

Use the top-level `code` namespace:

```ts
import { DEFAULT_CODE_LANGS, payloadMarkdown } from 'payload-markdown'

payloadMarkdown({
  code: {
    enhanced: true,
    fullBleed: false,
    langs: [...DEFAULT_CODE_LANGS, 'latex', 'r'],
    lineNumbers: true,
    shikiTheme: 'github-dark',
  },
})
```

Use collection-level `code` when one collection needs different behavior:

```ts
payloadMarkdown({
  code: {
    lineNumbers: true,
  },
  collections: {
    posts: {
      code: {
        langs: [...DEFAULT_CODE_LANGS, 'latex'],
        lineNumbers: false,
      },
    },
  },
})
```

## Options

- `enhanced`: applies the plugin's normalized code block renderer, defaulting to `true`
- `fullBleed`: lets fenced code blocks extend beyond the normal content width on larger screens
- `langs`: replaces or extends the Shiki language list
- `lineNumbers`: controls visible line numbers when enhanced rendering is enabled
- `shikiTheme`: selects the Shiki theme, defaulting to `github-dark`

`shikiTheme` is intentionally separate from directive `themes`.

## Default Languages

`DEFAULT_CODE_LANGS` includes:

```text
bash, cpp, java, js, ts, jsx, tsx, json, python, rust, html, css, yaml, sql
```

`bash` also highlights fences tagged `sh`, `shell`, `zsh`, or `shellscript`.

Extend it when authors need additional Shiki languages:

```ts
import { DEFAULT_CODE_LANGS, payloadMarkdown } from 'payload-markdown'

payloadMarkdown({
  code: {
    langs: [...DEFAULT_CODE_LANGS, 'go', 'php', 'vue'],
  },
})
```

If a fence uses an unknown language, the renderer falls back to plain text highlighting instead of failing the page.

## Language Fences

Use standard fenced code blocks with a language identifier:

````md
```ts
export function sum(a: number, b: number) {
  return a + b
}
```
````

The language hint is passed to Shiki during Markdown compilation.

## Fence Meta

Words after the language on the opening fence line are the block's meta. They add a title, mark lines, and change how one block is shown:

````md
```yaml title="orbit.yaml" {3-4} ins={6}
remote:
  name: origin
  url: https://example.com/orbit.git
  mode: mirror
sync:
  interval: 15m
```
````

| Token | Meaning |
| --- | --- |
| `title="…"` | A caption above the block. Single quotes and a bare word (`title=orbit.yaml`) work too. The title is text, never HTML |
| `{3-4}`, `{1,3-5}` | Highlighted lines: 1-based, ranges inclusive |
| `ins={6}`, `del={2-3}` | Inserted and removed lines, marked with `+` and `−` in the gutter as well as a tint |
| `wrap` | Long lines wrap under the line number instead of scrolling |
| `nolines` | No line numbers for this block |
| `terminal` | A terminal session: commands and their output (see below) |

Tokens are separated by whitespace; a quoted title or a `{…}` group may hold spaces. Groups of the same kind merge (`{1} {3}` is `{1,3}`), the last title wins, and lines past the end of the block are ignored.

A fence needs a language to carry meta: the first word is always the language. Use `text` for a block that should not be highlighted:

````md
```text title="Output" nolines
Synced 3 remotes.
```
````

A titled block renders as a figure, so the caption stays attached to the code:

```html
<figure data-code-figure class="md-code-figure">
  <figcaption class="md-code-title">orbit.yaml</figcaption>
  <pre class="shiki …">…</pre>
</figure>
```

Untitled blocks keep rendering as a bare `<pre>`. Line marks are classes on the line spans (`md-line-highlight`, `md-line-ins`, `md-line-del`) and `wrap` adds `md-code-wrap` to the `<pre>`. The tints are translucent, so they read on light and dark code themes; override them with `--pmd-code-highlight`, `--pmd-code-ins` and `--pmd-code-del`, and the caption with `--pmd-code-title-bg` and `--pmd-code-title-color`.

### Terminal Sessions

`terminal` separates what a reader types from what the program prints:

````md
```bash terminal
$ orbit remote add origin https://example.com/orbit.git \
    --mode mirror
Added remote "origin".
$ orbit sync
Synced 1 remote.
```
````

- A line starting with `$ ` is a command. The prompt is its own span, which cannot be selected.
- A command line ending in `\` continues on the next line.
- Every other line is output: plain text, never highlighted as shell.

The copy button copies only the commands, without prompts, one per line (continuation lines kept), so the copied text runs as is. A terminal block with no command lines copies everything. The `<pre>` carries `data-terminal`.

### With Enhanced Rendering Off

With `code.enhanced: false` the title, line marks, `wrap` and the terminal structure are still rendered and styled; `nolines` has nothing to remove, since that mode shows no line numbers.

### Meta Diagnostics

- An unknown token is ignored and reported once as `unknown-code-meta`. It is information only and never fails a strict check, so meta written for other tools (`copy`, `filename=…`) does no harm.
- A malformed range (`{a-b}`, `{5-2}`, `{0}`) or an unterminated quoted title (`title="a b`) is ignored and reported as `invalid-code-meta`, also information only.

Neither ever fails a strict check: content written before fence meta was read (```` ```jsx {props} ````) keeps validating.

The editor linter and the skills' checker report the same two diagnostics.

## Enhanced Rendering

Enhanced rendering provides:

- Shiki tokenization
- normalized spacing and layout
- optional line numbers
- empty-line normalization
- copy button behavior from the renderer client helper (commands only for `terminal` blocks)
- server-rendered HTML output

Disable it when you want output closer to raw Shiki:

```ts
payloadMarkdown({
  code: {
    enhanced: false,
  },
})
```

When `enhanced` is `false`, line numbers are disabled even if `lineNumbers` is `true`.

## Full-Bleed Code

Use `fullBleed` when long code examples should visually break out from normal prose width:

```ts
payloadMarkdown({
  code: {
    fullBleed: true,
  },
})
```

Renderer-level overrides use the same namespace:

```tsx
<MarkdownRenderer
  code={{ fullBleed: true }}
  markdown={content}
/>
```

## Legacy Aliases

The old `config.options` shape still works:

```ts
payloadMarkdown({
  config: {
    fullBleedCode: true,
    options: {
      enhancedCodeBlocks: true,
      langs: [...DEFAULT_CODE_LANGS],
      lineNumbers: true,
      theme: 'github-dark',
    },
  },
})
```

Prefer:

```ts
payloadMarkdown({
  code: {
    enhanced: true,
    fullBleed: true,
    langs: [...DEFAULT_CODE_LANGS],
    lineNumbers: true,
    shikiTheme: 'github-dark',
  },
})
```
