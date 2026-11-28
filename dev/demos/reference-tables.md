# Reference tables

Every table on this page documents **orbit**, a made-up file sync daemon, with
`:::docs-table` and `:::entry`. Rows have stable anchors: try
[`sync.conflicts.strategy`](#configuration-sync-conflicts-strategy) or
[`orbit remote add`](#orbit-commands-remote-add).

## Configuration

Keys live in `orbit.toml`. Dots nest them; the parents are created for you.

:::docs-table[Configuration]{kind="fields" filter="Filter keys…"}

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `sync.interval` | `duration` | `30s` | How often a remote is polled when it cannot push changes. |
| `sync.batch.max_files` | `integer` | `512` | Most files sent in one batch. |
| `sync.batch.max_bytes` | `size` | `64 MiB` | Largest batch, whichever limit is hit first. |
| `sync.conflicts.strategy` | `newest\|keep-both\|ask` | `keep-both` | What happens when both sides changed a file. |
| `sync.conflicts.suffix` | `string` | `.conflict` | Added to the losing copy under `keep-both`. |
| `storage.path` | `path` | `~/.orbit` | Where the index and the journal are kept. |
| `storage.journal.fsync` | `always\|batch\|never` | `batch` | When journal writes reach the disk. |
| `log.level` | `error\|warn\|info\|debug` | `info` | Verbosity of the daemon log. |

:::entry[sync.conflicts.strategy]{since="2.3"}
`ask` holds the file until someone picks a side with `orbit resolve`; the
other two never block.

```bash
orbit config set sync.conflicts.strategy ask
```
:::

:::entry[storage.journal.fsync]
`never` is only safe on filesystems with their own journal. `always` costs a
flush per write and is rarely worth it.
:::

:::

## `orbit push`

::docs-table[orbit push]{kind="options" striped}
| Option | Type | Default | Summary |
| --- | --- | --- | --- |
| `--remote` | `string` | `origin` | Remote to push to. |
| `--format` | `table\|json\|yaml` | `table` | Output format of the summary. |
| `--dry-run` | `flag` | | Print what would be sent without sending it. |
| `--parallel` | `integer` | `4` | Concurrent uploads, 1 to 32. |
| `--force-overwrite` | `flag` | | Replace remote files that changed since the last sync. |

## Commands

The command tree starts collapsed below the first level. Options are
children of the command they belong to.

:::docs-table[orbit commands]{kind="commands" expand="1" filter}

:::entry[remote]
Manage the remotes this replica syncs with.

:::entry[add]{args="<name> <url>"}
Add a remote and fetch its index.

:::entry[--mirror]{type="flag" since="2.1"}
Make this replica an exact copy of the remote.

Files that exist only here are deleted on the next sync. Use it for
read-only replicas, never for one people write to.
:::

:::entry[--key]{type="path" required}
Private key used to authenticate to the remote.
:::

:::

:::entry[remove]{args="<name>"}
Stop syncing with a remote. Local files are kept.

:::entry[--purge]{type="flag" deprecated="2.4"}
Also delete the remote's cached index. Superseded by `orbit gc`.
:::

:::

:::

:::entry[status]{args="[<path>…]"}
Show pending changes and the state of each remote.

:::entry[--watch]{type="flag"}
Keep refreshing until interrupted.
:::

:::

:::

## API parameters

::docs-table[POST /v1/replicas]{kind="params" dense}
| Parameter | Type | Required | Summary |
| --- | --- | --- | --- |
| `name` | `string` | yes | Display name, unique per account. |
| `region` | `eu-west\|us-east\|ap-south` | yes | Where the replica's index is stored. |
| `quota` | `size` | no | Storage limit; unlimited when absent. |
| `labels` | `object` | no | Free-form key/value pairs. |

## Platform support

::docs-table[Platform support]{kind="matrix"}
| Feature | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Filesystem watcher | yes | yes | partial |
| Sparse checkout | yes | yes | no |
| Tray icon | no | yes | yes |
| Service manager | yes | yes | yes |

## Troubleshooting

:::docs-table[Common problems]{kind="problems"}

| Symptom | Cause | Fix |
| --- | --- | --- |
| Files sync twice after a rename | The watcher missed the rename and saw a delete and a create. | Raise the watcher limit (`fs.inotify.max_user_watches` on Linux). |
| `orbit push` hangs at 99 % | The last batch is waiting for a slow remote. | Lower `sync.batch.max_bytes` or check the remote's disk. |
| Conflicts pile up | `sync.conflicts.strategy` is `ask` and nobody resolves them. | Run `orbit resolve --all newest`, or switch to `keep-both`. |

:::

## Glossary

::docs-table[Glossary]{kind="terms"}
| Term | Definition |
| --- | --- |
| Replica | One copy of a synced folder, on one machine. |
| Remote | Another replica this one exchanges changes with. |
| Journal | The append-only log of changes not yet confirmed by every remote. |

## One endpoint

:::entry[GET /v1/replicas/{id}]{kind="endpoint" perm="replicas.read" since="2.0"}
Returns one replica with its remotes and quota.

Responds with `404` when the replica does not exist or belongs to another
account; the two are not distinguished.
:::

## By platform

:::tabs

:::tab[Linux]{value="linux"}
::docs-table[Linux paths]{kind="paths"}
| Path | Owner | Mode | Purpose |
| --- | --- | --- | --- |
| `/etc/orbit/orbit.toml` | `root` | `0644` | System-wide configuration. |
| `/var/lib/orbit/journal` | `orbit` | `0700` | Journal of unconfirmed changes. |
| `/var/lib/orbit/index` | `orbit` | `0700` | File index. |
:::

:::tab[macOS]{value="macos"}
::docs-table[macOS paths]{kind="paths"}
| Path | Owner | Mode | Purpose |
| --- | --- | --- | --- |
| `/Library/Application Support/orbit/orbit.toml` | `root` | `0644` | System-wide configuration. |
| `$HOME/Library/Caches/orbit` | user | `0700` | File index and journal. |
:::

:::
