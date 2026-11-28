# Golden stress: nesting, grids, closers and auto-close

## Deep nesting

:::section{theme="panel"}

## Inside section

:::cards{columns="2"}

:::card[Card with tabs]

:::tabs
:::tab[One]

:::callout[Nested callout]{variant="tip"}

:::details[Nested details]
Deep body with **markdown**.

:::steps
### Nested step
Body.
:::

:::

:::

:::
:::tab[Two]
::button[Nested button]{href="/nested"}
:::
:::

:::

:::card[Second]
:::buttons
::button[In card]{href="/in-card"}
:::
:::

:::

:::endsection

## Grids closing on headings

### Before grid

:::2col

#### Cell one

One.

#### Cell two

Two.

## Shallower heading closes the grid

After the grid.

:::3col

## Top-level grid cell

Text.

## Another

Text.

# H1 closes it

Text.

:::endcol

## Grids inside sections

:::section
:::2col
## A
a
:::3col
## B
b
:::endcol
:::endsection

:::section
:::2col
## A
a
:::endsection

## Section closer closes grid

:::2col
### X
x
:::section
Section inside grid.
:::endsection
:::endcol

## Generic closers

:::callout
outer
:::callout
inner
:::
back in outer
:::

:::details
details
:::callout
callout
:::endcol
after stray endcol in callout
:::
:::

## Stray closers

:::

:::endcol

:::end

:::endsection

text

:::

## Markers that are not directives

::::callout
four colons
::::

:::callout extra words after marker
:::

:::callout[unclosed label
text
:::

:::callout{unclosed="brace"
text

:::callout}
body
:::

:::not-real
unknown container
:::

:::Callout
capitalised
:::

\:::callout
escaped marker
\:::

`:::callout` in inline code.

*:::toc* in emphasis.

[:::toc](#x) in a link.

&#58;::callout character reference.

::not-leaf[x]

::button[Go] trailing words

::button[Unclosed{href="/x"}

::badge[unclosed

:::callout
::: trailing text on closer
:::

Text then
:::callout
marker in the middle of a paragraph
:::
more text

## Leaves in containers and lazy lines

:::buttons
::button[One]{href="/1"}
Some prose between buttons.
::button[Two]{href="/2"}
:::

## Auto-closed at end of document

:::section{theme="muted"}

:::cards

:::card[Unclosed card]
The document ends here.

:::tabs
:::tab[Unclosed tab]
text
