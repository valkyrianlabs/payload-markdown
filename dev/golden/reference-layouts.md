# Reference layouts

::docs-table{kind="paths" stack="never" dense striped}
| Path | Owner | Mode | Purpose |
| --- | --- | --- | --- |
| `/var/lib/exampled` | `exampled` | `0750` | State. |
| `/var/lib/exampled/keys` | `exampled` | `0700` | Signing keys. |
| `/var/log/exampled` | `exampled` | `0750` | Logs. |

:::docs-table[Platform support]{kind="matrix" theme="panel" palette="sky"}

| Feature | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Mount | yes | partial | no |
| Tray icon | no | yes | — |

:::

:::docs-table[Glossary]{kind="terms"}

:::entry[Replica]
A named storage space with its own key.

Replicas can be local or remote.
:::

:::entry[Lane]{aliases="channel"}
A transfer path between a client and the server.
:::

:::

:::docs-table[Tree, collapsed]{layout="tree" expand="none" filter="Filter keys…" columns="type,summary"}

:::entry[root]{type="object" open}
Top-level object.

:::entry[child]{type="string" platform="linux"}
A child field.

Detail paragraph for the child.
:::

:::

:::

:::entry[GET /v1/items]{kind="endpoint" perm="items.read" since="1.0" theme="muted"}
Lists items.

```json
{ "items": [] }
```
:::

The `#id` shorthand also works:

:::docs-table[Anchored]{#anchored-table}

| Name | Summary |
| --- | --- |
| `alpha` | First. |

:::entry[alpha]{#alpha-row open}
Alpha detail.
:::

:::

With the golden config, `:::flags` is a preset for `docs-table` with `kind="options"`:

:::flags[Golden preset]

:::entry[--golden]{type="flag"}
Uses the configured preset and kind.
:::

:::
