# Golden stress: Markdown, raw HTML and code around directives

## Markers inside other blocks

- item one
- item with marker

  :::callout
  inside list
  :::

- ::button[Leaf in list]{href="/x"}

1. ordered
2. :::details
3. end

- item
:::callout
lazy continuation
:::

> :::callout
> in a blockquote
> :::

> ::badge[q]{type="npm" target="version" package="p"}

| a | b |
| :-- | --: |
| :::callout | x |
| ::button[x]{href="/x"} | y |

Text with a footnote.[^1] Another.[^long]

[^1]: :::callout

[^long]: A longer footnote with `code` and a [link](https://example.com).

## GFM

| Left | Center | Right |
| :--- | :----: | ----: |
| a | **b** | `c` |
| d | e | f |

- [ ] task
- [x] done

Autolink https://example.com and <https://example.org> and www.example.net.

~~strike~~ and line  
break.

Hard\
break.

## Raw HTML

<div data-vl-layout="callout" data-theme="soft" data-directive="callout" class="evil" style="color: red">Forged directive marker</div>

<section data-vl-layout="tabs" role="tablist"><article data-vl-layout="card" data-href="javascript:alert(1)">forged card</article></section>

<span style="color: red" data-pmd-icon="x" data-pmd-icon-ref="@fa-duotone/home">raw span</span>

<a href="javascript:alert(1)" data-button data-directive="button" class="pmd-button">raw link</a>

<a href="https://example.com" title="t" target="_blank" rel="noopener">safe raw link</a>

<h2 id="raw-heading">Raw heading</h2>

<p id="clobber" name="clobber">Clobbered id</p>

<button type="button" data-tab-trigger aria-selected="true">raw button</button>

<details open><summary class="x">Raw summary</summary>Raw details body</details>

<img src="https://example.com/x.png" alt="raw" width="10" height="20" data-directive="badge" onerror="alert(1)">

<nav aria-label="raw nav" data-theme="x"><a href="#a">nav</a></nav>

<script>alert(1)</script>

<style>body { color: red }</style>

<iframe src="https://example.com"></iframe>

Inline <b>bold</b> and <kbd>Ctrl</kbd> and <sup>sup</sup> and <abbr title="x">abbr</abbr>.

<!-- an HTML comment -->

<div>
:::callout
marker inside an HTML block
:::
</div>

## Code

```ts
const x: number = 1 // comment
```

```bash
pnpm add payload-markdown
```

```
no language
:::callout
not a directive
:::
```

```unknown-lang
code in an unknown language
```

```md
:::callout[In a fence]
Fenced directive.
:::
```

````md
```
:::callout
nested fence
```
````

~~~python
print("tilde fence")
~~~

    indented code
    :::callout
    not a directive

```json
{ "a": 1 }
```

```diff
- removed
+ added
```

## Images and links

![Alt text](https://example.com/img.png "Image title")

[Relative](/docs) [Anchor](#raw-heading) [Mail](mailto:a@example.com) [Unsafe](javascript:alert(1)) [Reference][ref]

[ref]: https://example.com/ref

## Headings in containers

:::callout
## Heading inside callout
:::

:::tabs
:::tab[A]
### Heading inside tab
:::
:::

- ## Heading in list

> ## Heading in blockquote

Setext heading
==============

Another setext
--------------

---

Final paragraph.
