# Golden stress: invalid values, unknown attributes and themes

## Unknown attributes

:::callout{variant="tip" titel="Typo" colour="red"}
Unknown attributes with and without suggestions.
:::

:::section{them="panel"}
Typo on section.
:::

:::cards{column="2" cardThem="glass"}
:::card[A]{hrf="/a" eyebrw="x"}
A.
:::
:::

::button[Go]{href="/go" varient="primary" sise="lg"}

::badge[x]{type="npm" target="version" package="p" packge="q"}

## Invalid enum values

:::callout{variant="caution"}
Invalid variant.
:::

:::buttons{align="middle" gap="xl" stack="sometimes"}
::button[Go]{href="/go" variant="huge" size="xxl" iconPosition="top" icon="@fa-duotone/home"}
:::

:::badges{align="top" gap="xxl" wrap="maybe"}
::badge[x]{type="npm" target="version" package="p" style="round"}
:::

:::steps{variant="timeline" layout="masonry" columns="7" numbered="perhaps"}
### One
Body.
:::

:::cards{columns="9" linkScope="everywhere"}
:::card[A]{linkScope="nowhere"}
A.
:::
:::

:::toc{depth="0"}
:::

:::toc{depth="9"}
:::

:::toc{depth="two"}
:::

## Unknown themes

:::callout{theme="warning"}
A callout variant name used as a theme.
:::

:::callout[Info as theme]{theme="info" variant="tip"}
Another variant name as a theme, with a real variant.
:::

:::callout{theme="danger"}
Danger as theme.
:::

:::callout{theme="note"}
Note as theme.
:::

:::callout{theme="loud"}
A theme that is not a variant either.
:::

:::callout{theme="Warning"}
Capitalised variant name as a theme.
:::

:::section{theme="nope"}
Unknown section theme.
:::

:::2col{theme="nope" cellTheme="nope"}
### A
a
### B
b
:::endcol

:::cell{theme="nope"}
Unknown cell theme.
:::

:::details{theme="nope"}
Unknown details theme.
:::

:::toc{theme="nope"}
:::

:::steps{theme="nope" stepTheme="nope"}
### Step
Body.
:::

:::cards{theme="nope" cardTheme="nope"}
:::card[A]{theme="nope"}
A.
:::
:::

:::tabs{theme="nope" tabTheme="nope"}
:::tab[A]{theme="nope"}
A.
:::
:::

## Unknown palettes and icons

:::callout{palette="nope" iconPalette="nope2" icon="@fa-duotone/home palette=nope3"}
Unknown palettes.
:::

:::callout{icon="@fa-duotone/home, @fa-duotone/rocket"}
Two icons on a single-icon directive.
:::

:::callout{icon="@fa-duotone/home size=2 palette=sky"}
Unknown icon entry option.
:::

:::card[Icons]{icon="@fa-duotone/missing, @unknown-pack/thing, not-an-icon-ref"}
Missing icon, unknown pack, invalid ref.
:::

::button[Two icons]{href="/x" icon="@fa-duotone/home, @fa-duotone/rocket"}

::button[Bad icon]{href="/x" icon="nope"}

::button{href="/x"}

::button[No href]

::button[Unsafe]{href="javascript:alert(1)"}

## Unsafe URLs

:::card[Unsafe]{href="javascript:alert(1)"}
Body.
:::

:::cards{href="data:text/html,x"}
:::card[A]
A.
:::
:::

::badge[unsafe]{type="static" label="a" message="b" href="vbscript:x"}

::badge[unsafe src]{src="javascript:alert(1)"}

## Badge resolver problems

::badge[missing type]{target="version" package="p"}

::badge[unknown type]{type="pypi" target="version" package="p"}

::badge[missing package]{type="npm" target="version"}

::badge[wrong target]{type="debian" target="stars" package="curl"}

::badge[constructor]{type="constructor"}

::badge[proto]{type="__proto__"}

::badge[interval]{type="npm" target="downloads" package="p" interval="weekly"}

::badge[static no message]{type="static" label="a"}

## Label conflicts

:::callout[Label]{title="Different title"}
Conflict.
:::

:::details[Label]{title="Other"}
Conflict.
:::

:::card[Label]{title="Other"}
Conflict.
:::

:::tab[Label]{label="Other"}
Tab outside tabs with a conflict.
:::

:::toc[Label]{title="Other"}
:::

## Tabs problems

:::tabs
No tab children.
:::

:::tabs{default="missing"}
:::tab[A]
a
:::
:::

:::tabs
:::tab[Same]
1
:::
:::tab[same]
2
:::
:::tab{value="same"}
3
:::
:::

## Cards link overrides

:::cards{href="/all" linkScope="section"}
:::card[Override]{href="/own"}
Ignored override.
:::
:::card[Scope override]{linkScope="title"}
Ignored override.
:::
:::card[NewTab override]{newTab="true"}
Ignored override.
:::
:::

## Toc with content

:::toc
Authored content inside toc.
:::
