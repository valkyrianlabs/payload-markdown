<!--
vl-release staged release notes: the user-facing story of the NEXT release.
Maintained continuously while working; `vlr prepare` promotes it into the release notes
history (and the GitHub release) and resets this file to this template.

Format: the first line is "# <release title>" WITHOUT a version number (vlr adds it).
Everything after the title is the Markdown release body. Describe the resulting behavior
for users and operators; keep it representative of what actually ships.

Parallel changes: add a file per change to .release/notes.d/ (and .release/changelog.d/)
instead of editing this file; `vlr prepare` appends them below this body. The title here
is still required; the body may then be empty.
-->
# Reference companions: inline roles, synopses, fence meta, exchanges and indexes

The rest of the reference-documentation feature set that started with `docs-table` in 1.9.1. The syntax is additive: content that uses none of it renders byte for byte as before.

Content that already contained what is now syntax changes:

- **Code-fence info strings.** A fence that carried `title="…"`, `{2,4-6}`, `ins={…}`, `del={…}`, `wrap`, `nolines` or `terminal` after its language now acts on it. Other words after the language (```` ```js filename.js ````) are ignored as before and reported as an info hint, which never fails a strict check or an MCP write.
- **A fence with the language `usage`** renders as a command synopsis instead of plain code.
- **`:kbd[`, `:since[`, `:deprecated[`, `:ref[` and `:fact[`** at the start of a word in prose are now inline roles. Write `\:kbd[` for the literal text.
- **`::usage`, `:::exchange`, `:::related` and `:::index`** used to be reported as unknown directives and rendered as text; they now render.

##### Inline roles: `:name[label]{attributes}`

A third directive form for things that live inside sentences and table cells. Five names are roles; any other `:word[` stays text, `\:kbd[x]` escapes one, and nothing is read inside code, raw HTML or URLs.

```md
Press :kbd[Ctrl+C] to stop a sync. Pushing a single file works :since[2.4];
see :ref[orbit push --format] for machine-readable output.
```

- `:kbd[Ctrl+C]` renders key caps; `:since[1.24]` and `:deprecated[1.30]` render version badges and, inside a reference entry, fill that entry's `since` / `deprecated` field when it does not state one.
- `:ref[…]` links to a reference entry on the page by name, path or `#id`, with the entry's summary as the link title. A target that is not on the page is asked of the new `resolve.ref` host function; with no answer it is reported as `unresolved-ref`, and a resolver that throws as `ref-resolve-failed`.
- `:fact[36972]{id="config:device.port"}` shows the value exactly as written and binds it to a source fact for `pmdocs facts check`. The renderer only validates the syntax; nothing is fetched at render time and the id never reaches the HTML.

##### `::usage`: synopses that wrap

`::usage[orbit remote add <name> <url> [--mode mirror|two-way] [--yes]]` (or a ```` ```usage ```` fence for several lines) tokenises a command synopsis, wraps it at group boundaries with a hanging indent, and links each option to its row in the nearest `docs-table`.

##### Code fences carry meta

After the language: `title="…"`, highlighted lines `{2,4-6}`, `ins={…}` / `del={…}` marks (with a `+` / `−` gutter mark, not colour alone), `wrap`, `nolines`, and `terminal`. In a `terminal` block, lines starting with `$ ` are commands and everything else is output; the copy button copies only the commands. Unknown meta is reported as an info hint (`unknown-code-meta`), malformed ranges as `invalid-code-meta`.

##### `:::exchange`, `:::related`, `:::index` and synced tabs

- `:::exchange[Title]` pairs the code blocks inside it as a request and its responses, side by side when there is room, with status and method badges read from the fence titles.
- `:::related` renders an ordinary Markdown list of links as compact cards. A host can fill in missing titles and descriptions through `resolve.page`.
- `:::index{kind="command"}` lists the page's reference entries as links: every command, every config key, everything `deprecated`, everything `since="1.28"`.
- `:::tabs{sync="os"}`: tab sets with the same key switch together and remember the reader's choice.

##### Bindings: a row that is deliberately unbound

In a `docs-table` with `from`, a `fact` of `-` (a `fact` cell, or `fact="-"` on an entry) marks a row the author adds on purpose: it has no source binding, so `pmdocs facts check` leaves it alone.

##### For integrators

- `MarkdownRenderConfig.resolve` (`ref`, `page`): optional host lookups, sync or async, server side only.
- `directive-spec.json` gains the keys `inline`, `codeFences`, `usage`, `exchange`, `related`, `index`, `tabs.sync` and `docsTable.bindings.unbound`; `docs-table-vectors.json` gains vectors for inline roles and the unbound marker, and an optional per-vector `inlineFacts` list. `specVersion` is unchanged and existing vectors are byte-identical.
- The editor linter and the skills' checker report the same diagnostics as the renderer for the new syntax; the checker now prints info findings as `info:` without failing.
