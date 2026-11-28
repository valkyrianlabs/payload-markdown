# Golden stress: every directive, every attribute

Intro paragraph with **strong**, _emphasis_, `code`, ~~strike~~ and a [link](https://example.com "Example").

:::toc[On this page]{depth="2" theme="compact"}
:::

:::toc{title="Deep contents" depth="6" theme="sidebar"}
:::

:::toc
:::

## Layout

:::section{theme="panel" palette="ocean"}

## Section heading

Section body.

:::2col{theme="panel" cellTheme="panel"}

### Left column

Left text.

### Right column

Right text.

:::endcol

:::3col

### One

1

### Two

2

### Three

3

:::endcol

:::2col

:::cell{theme="panel"}
Explicit cell one.
:::

:::cell
Explicit cell two.
:::

:::

:::endsection

:::section
Plain section closed with end.
:::end

:::section{theme="muted"}
Section closed with generic closer.
:::

## Buttons

:::buttons{align="center" gap="lg" stack="always"}
::button[Primary]{href="/docs" variant="primary" size="lg"}
::button[Secondary]{href="https://example.com" variant="secondary" size="sm" newTab=true}
::button[Outline]{href="/a" variant="outline" icon="@fa-duotone/home" iconPosition="right"}
::button[Ghost]{href="/b" variant="ghost" icon="@fa-duotone/rocket palette=ocean" palette="ocean" iconPalette="forest"}
::button[Link]{href="mailto:hi@example.com" variant="link" ariaLabel="Mail us"}
::button[]{href="/icon-only" icon="@fa-duotone/home" ariaLabel="Home"}
:::

:::buttons{align="right" gap="sm" stack="never"}
::button[Multi line]{
  href="/multi"
  variant="primary"
  size="md"
  icon="@fa-duotone/rocket"
  iconPosition="left"
  newTab=false
  ariaLabel="Multi line button"
}
:::

::button[Standalone]{href="/standalone"}

## Badges

:::badges{align="center" gap="sm" wrap="false"}
::badge[npm version]{type="npm" target="version" package="@valkyrianlabs/payload-markdown"}
::badge[npm downloads]{type="npm" target="downloads" package="payload" interval="dm" href="https://www.npmjs.com/package/payload"}
::badge[license]{type="npm" target="license" package="payload" style="flat-square" newTab=true href="https://example.com/license"}
::badge[workflow]{type="github" target="workflow" repo="valkyrianlabs/payload-markdown" workflow="deploy.yml"}
::badge[release]{type="github" target="release" repo="valkyrianlabs/payload-markdown" style="for-the-badge"}
::badge[stars]{type="github" target="stars" repo="valkyrianlabs/payload-markdown" style="social"}
::badge[debian]{type="debian" target="version" package="curl"}
::badge[apt]{type="apt" target="version" package="vaulthalla" repo="apt.vaulthalla.sh"}
::badge[static]{type="static" label="release" message="1.8 preview" color="8b5cf6" labelColor="555" logo="github" logoColor="white" cacheSeconds="3600" alt="Static badge"}
::badge{src="https://img.shields.io/badge/custom-badge-blue" alt="custom"}
:::

:::badges
::badge[path]{path="/badge/a-b-c"}
:::

## Callouts

:::callout
Default note callout.
:::

:::callout[Info title]{variant="info"}
Info callout with a [link](/docs).
:::

:::callout{variant="tip" title="Tip from attribute"}
- one
- two

:::

:::callout[Warning]{variant="warning" theme="solid"}
Warning body.
:::

:::callout[Danger]{variant="danger" theme="glass" icon="@fa-duotone/rocket"}
Danger body.
:::

:::callout{variant="success" icon="@fa-duotone/home palette=forest" palette="ocean" iconPalette="forest"}
Success with icon and no title.
:::

:::callout[Same]{title="Same"}
Label equal to title attribute.
:::

## Details

:::details
Default title details.
:::

:::details[Open details]{open="true" theme="muted" palette="ocean"}
Open body.
:::

:::details{title="Attribute title" open="false" theme="glass"}
Closed body.
:::

## Steps

:::steps
### First
Do one.
### Second
Do two.
#### Not a step
:::

:::steps{variant="cards" layout="grid" columns="3" numbered="false" theme="glass" stepTheme="cyan" palette="ocean"}

## Grid one

Body.

## Grid two

Body.

:::

:::steps{variant="cards" layout="stack" theme="muted"}

### Stack one

Body.

:::

:::steps{variant="cards" layout="grid" columns="auto" numbered}

### Auto columns

Body.

:::

## Cards

:::cards{columns="2" theme="compact" cardTheme="glass"}

:::card[Plain card]
Body.
:::

:::card{title="Attribute card" eyebrow="Eyebrow" icon="@fa-duotone/home, @fa-duotone/rocket palette=forest" theme="cyan"}
Body with icons.
:::

:::

:::cards{columns="4" href="/section-link" linkScope="section" newTab="true" palette="ocean" iconPalette="forest"}

:::card[Section linked A]
A.
:::

:::card[Section linked B]{theme="violet"}
B.
:::

:::

:::cards{columns="auto" href="/card-link" linkScope="card" theme="spacious"}

:::card[Inherits link]
Body.
:::

:::card[Own link]{href="/own" linkScope="title" newTab="true"}
Body.
:::

:::

:::cards{columns="1" href="/title-link" linkScope="title" theme="feature-grid"}

:::card[Title linked]{eyebrow="Eyebrow"}
Body.
:::

:::

:::card[Standalone full link]{href="https://example.com" linkScope="full" theme="emerald" palette="ocean"}
Standalone card body with an [inner link](/inner).
:::

:::card[Standalone title link]{href="/title" linkScope="title" theme="amber"}
Body.
:::

:::card{theme="danger" icon="@fa-duotone/rocket"}
Untitled card.
:::

## Tabs

:::tabs{default="npm" theme="glass" tabTheme="muted" palette="ocean"}

:::tab[pnpm]
```bash
pnpm add payload-markdown
```
:::

:::tab[npm]{value="npm"}
```bash
npm install payload-markdown
```
:::

:::tab{label="Yarn" theme="glass"}
Yarn body.
:::

:::tab[Disabled]{disabled="true"}
Disabled body.
:::

:::tab[Not disabled]{disabled="false"}
Enabled body.
:::

:::

:::tabs{theme="underline"}
:::tab[camelCaseLabel]
One.
:::
:::tab[日本]
Two.
:::
:::tab[Hello, World!]
Three.
:::
:::

:::tabs{theme="pills" default="中文"}
:::tab[日本]
a
:::
:::tab[中文]
b
:::
:::

:::tabs{default="Second"}
:::tab[First]{disabled}
1
:::
:::tab[Second]
2
:::
:::

## Attribute syntax

:::callout {variant="tip"}
Space before the brace.
:::

:::callout variant=info
Unbraced key=value.
:::

:::callout{#custom-id .extra-class variant="note"}
Id and class shorthand.
:::

:::callout{
  variant="warning"
  title="Multi-line attributes"
}
Body.
:::

:::callout[Label with [nested] brackets]{variant="info"}
Nested brackets in the label.
:::

:::callout[Escapes]{title="Quote \" and &amp; entity"}
Escapes in attributes.
:::

## Headings

### Duplicate

### Duplicate

### Duplicate-1

### What's New?

### 日本語

### API v2.0

#### Deep heading

##### Deeper heading

###### Deepest heading
