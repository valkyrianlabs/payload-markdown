# Reference diagnostics

::docs-table{kind="options"}

Not a table, so the line above stays text.

:::docs-table{kind="nope" columns="name,nope,summary" layout="grid" stack="sometimes" expand="deep"}

| Name | Summary | Default |
| --- | --- | --- |
| `a` | First. | `1` |
| `a` | Duplicate. | `2` |

| Second | Table |
| --- | --- |
| x | y |

:::entry[a]{default="3"}
Conflicting default.
:::

:::

::docs-table{from="nope" keep="broken" omit="x" complete="perhaps"}
| Option | Summary | fact |
| --- | --- | --- |
| `--x` | X. | relative |
| `--y` | Y. | :missing-source |

:::entry[standalone]{fact="relative"}
Has a child, which needs a table.

:::entry[child]
Child.
:::

:::

- ::docs-table{kind="options"}
- :::entry[in a list]

```text
::docs-table{kind="options"}
| a | b |
| - | - |
```

:::docs-table
:::
