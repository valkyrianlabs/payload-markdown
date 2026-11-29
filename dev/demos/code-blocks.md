# Code blocks, synopses and exchanges

Fence meta, `::usage` and `:::exchange` on one page. The e2e suite (dev/e2e.spec.ts) drives `/code-blocks`, which renders this file.

## Fence meta

```yaml title="orbit.yaml" {3-4} ins={6} del={5}
remote:
  name: origin
  url: https://example.com/orbit.git
  mode: mirror
  interval: 5m
  interval: 15m
```

```text title="A long line" wrap nolines
orbit: the remote "origin" could not be reached over https://example.com/orbit.git; the next attempt is in 15 minutes, and the replica keeps serving the last synced index until then.
```

## Terminal

```bash terminal
$ orbit remote add origin https://example.com/orbit.git \
    --mode mirror
Added remote "origin".
$ orbit sync
Synced 1 remote (it's up to date).
```

```bash terminal
Nothing but output here.
```

## Usage

::usage[orbit remote add <name> <url> [--mode mirror|two-way|read-only] [--interval <duration>] [--yes]]

::docs-table[orbit remote add]{kind="options"}
| Option | Type | Default | Summary |
| --- | --- | --- | --- |
| `--mode` | `mirror\|two-way\|read-only` | `mirror` | How the remote is kept in step. |
| `--interval` | `duration` | `15m` | Time between syncs. |
| `--yes, -y` | `flag` | | Skip the confirmation. |

## Exchange

:::exchange[Create a remote]

```text title="Request"
POST /v1/remotes
{ "name": "origin", "url": "https://example.com/orbit.git" }
```

```json title="201 Created"
{ "name": "origin", "mode": "mirror" }
```

```json title="409 Conflict"
{ "error": "remote_exists" }
```

:::
