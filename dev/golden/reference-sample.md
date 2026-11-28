# Example service reference

A made-up service, `exampled`, documented with reference tables. Every table
below still reads as an ordinary Markdown table or list in the source.

:::toc
:::

## Configuration

Keys are dotted paths in `/etc/exampled/config.yaml`. The tree is built from
the dots: `server` and `storage.s3` have no row of their own, and the
`server.tls` entry below fills its synthesised parent.

:::docs-table[Configuration keys]{kind="fields" from="config:" expand="1"}

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `server.listen` | `address` | `127.0.0.1:8080` | Address the HTTP listener binds. |
| `server.workers` | `n` | `4` | Request worker threads. |
| `server.tls.cert` | `path` | | Certificate chain in PEM. |
| `server.tls.key` | `path` | | Private key in PEM. |
| `storage.backend` | `local\|s3` | `local` | Where blobs are stored. |
| `storage.s3.bucket` | `string` | | Bucket name when the backend is `s3`. |

:::entry[server.tls]
TLS for the HTTP listener. Both files are read once at start-up.
:::

:::entry[storage.backend]{since="2.1"}
`s3` needs the `storage.s3.*` keys.

Changing the backend does not move existing blobs.
:::

:::

## `exampled serve` options

:::docs-table[exampled serve]{kind="options" from="cli:serve"}

| Option | Type | Default | Summary |
| --- | --- | --- | --- |
| `--config <file>` | `path` | `/etc/exampled/config.yaml` | Configuration file to read. |
| `--log-level` | `error\|warn\|info\|debug` | `info` | How much to log. |
| `--foreground` | `flag` | | Do not detach from the terminal. |

:::entry[--log-level]{env="EXAMPLED_LOG"}
`debug` also logs request headers, so do not use it in production.
:::

:::

The one-line form needs no closing marker:

::docs-table[Environment]{kind="env"}
| Variable | Default | Meaning |
| --- | --- | --- |
| `EXAMPLED_LOG` | | Overrides `--log-level`. |
| `EXAMPLED_HOME` | `/var/lib/exampled` | State directory. |

## Commands

:::docs-table[exampled CLI]{kind="commands" from="cli:" expand="1"}

:::entry[user]
Manage user accounts.

:::entry[user add]{args="<name>" perm="admin"}
Create a user.

:::entry[--role]{type="viewer|editor|admin" default="viewer"}
Role of the new user.
:::

:::entry[--email]{type="string" required}
Contact address; an invitation is sent there.
:::

:::

:::entry[user remove]{args="<name>" perm="admin" deprecated="2.4"}
Delete a user. Use `user disable` instead; removal cannot be undone.

:::entry[--yes]{type="flag"}
Skip the confirmation prompt.
:::

:::

:::

:::entry[status]{perm="viewer"}
Print the service status.
:::

:::

Exit codes are the same for every command:

:::docs-table[Exit codes]{kind="exit-codes" layout="list"}

| Code | Meaning |
| --- | --- |
| `0` | Success. |
| `69` | The service is not running. |

:::entry[69]
Start it with `exampled serve`.
:::

:::
