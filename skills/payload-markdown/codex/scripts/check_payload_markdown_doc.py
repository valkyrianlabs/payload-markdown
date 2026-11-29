#!/usr/bin/env python3
"""Lightweight checks for docs authored with Payload Markdown directives.

Directive knowledge (names, kinds, close markers, attributes, enum values,
badge types and targets) comes from ``../reference/directive-spec.json``,
which is generated from the renderer's directive registry. When the spec is
missing or unreadable, the embedded fallback tables below are used. Pass
``--spec PATH`` to use another spec (for example ``dist/directive-spec.json``).

The checker is line based. It mirrors the renderer's rules that can be
derived from a single line, a simple open/close stack and the shape of pipe
tables:

- markers only open directives at the start of a top-level line (markers in
  list items, blockquotes and table cells render as text);
- a whole-line container marker at column 0 directly after a table row, or
  as a lazy continuation of a list item or blockquote line, ends that block
  and is a directive line (the renderer's grammar does the same);
- text after a container marker must be ``[label]``, ``{attributes}`` or
  ``key=value`` tokens, otherwise the line renders as text;
- ``:::`` closes the innermost container, ``:::endcol`` the nearest grid,
  ``:::end``/``:::endsection`` the nearest section; stray closers and
  containers left open are reported;
- unknown directives, unknown attributes (except on directives with open
  attribute sets, such as ``entry``) and invalid enum values;
- directive presets (``presets`` in the spec) expand to their directive;
- reference tables: the one-line ``::docs-table`` form needs a pipe table
  next, ``kind`` must name a known kind, binding attributes and ``fact``
  cells must be well formed, ``#id`` overrides are slugged, a container
  ``docs-table`` holds one pipe table, and child entries need a table;
- ``tabs sync`` needs a key; ``related`` needs a list item that starts
  with a link; ``index`` is closed right after its marker.

- inline directives (``:kbd[…]``, ``:since[…]``, ``:deprecated[…]``, ``:ref[…]``,
  ``:fact[…]{id="…"}``; roles from the spec's ``inline`` key): outside code,
  raw HTML and marker lines, with the renderer's boundary and escape rules;
  unknown attributes, ``:fact`` id/field problems, blank facts (info) and
  empty labels. A label that does not close on its line is skipped (it may
  continue on the next line) unless the paragraph or table cell ends there;
- code fences: the meta after the language (``title="…"``, ``{3-4}``,
  ``ins={…}``, ``del={…}``, ``wrap``, ``nolines``, ``terminal``); unknown
  tokens are ``unknown-code-meta`` (info: printed, never a failure) and
  malformed ranges or an unterminated quoted title ``invalid-code-meta``
  (both info: fence meta never fails the check), each message once per file;
- ``::usage[…]`` and ```` ```usage ```` fences: ``usage-empty`` and
  ``usage-unbalanced`` (a ``[``, ``]`` or ``<`` that does not balance);
- ``:::exchange`` holding fewer than two code fences directly inside it
  (``exchange-needs-pair``).

Row-level checks of reference tables (duplicates, joins, columns, keys) and
``:ref`` targets need the table model: validate with the renderer
(``markdownValidate``) for those. So do ``related-item-no-link`` (it needs
the inline parse of each item) and ``index-empty`` (it needs every entry of
the page).

Findings carry the renderer's stable diagnostic code where one exists
(``--json`` prints them); ``dist/docs-table-vectors.json`` is the parity
contract (dev/spec.int.spec.ts runs this checker against every vector).
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

DEFAULT_SPEC_PATH = Path(__file__).resolve().parent.parent / "reference" / "directive-spec.json"

# Fallback tables, used only when the generated spec cannot be loaded.
FALLBACK_CONTAINER_DIRECTIVES = {
    "callout",
    "details",
    "toc",
    "steps",
    "cards",
    "card",
    "buttons",
    "badges",
    "tabs",
    "tab",
    "section",
    "2col",
    "3col",
    "cell",
    "docs-table",
    "entry",
    "exchange",
}
FALLBACK_LEAF_DIRECTIVES = {"button", "badge", "usage"}
FALLBACK_WRAPPER_LEAVES = {"docs-table"}
FALLBACK_OPEN_ATTRIBUTES = {"entry"}
FALLBACK_BADGE_TYPES = {"static", "npm", "github", "debian", "apt"}
FALLBACK_BADGE_TARGETS = {
    "npm": {"version", "downloads", "license"},
    "github": {"workflow", "release", "license", "stars"},
    "debian": {"version"},
    "apt": {"version"},
}
# Inline roles: name -> (attributes, empty label: required | optional | blank).
FALLBACK_INLINE_ROLES = {
    "kbd": ((), "required"),
    "since": ((), "required"),
    "deprecated": ((), "optional"),
    "ref": (("to",), "required"),
    "fact": (("id", "field"), "blank"),
}
FALLBACK_FACT_FIELD = r"^[A-Za-z0-9][A-Za-z0-9_.-]*$"
FALLBACK_CLOSE_MARKERS = {
    ":::": "innermost",
    ":::end": "section",
    ":::endcol": "grid",
    ":::endsection": "section",
}


class Spec:
    def __init__(self, data: dict | None):
        self.loaded = data is not None
        if data is None:
            self.containers = set(FALLBACK_CONTAINER_DIRECTIVES)
            self.leaves = set(FALLBACK_LEAF_DIRECTIVES)
            self.close_markers = dict(FALLBACK_CLOSE_MARKERS)
            self.badge_types = set(FALLBACK_BADGE_TYPES)
            self.badge_targets = {key: set(value) for key, value in FALLBACK_BADGE_TARGETS.items()}
            self.attributes: dict[str, dict[str, dict]] = {}
            self.grids = {"2col", "3col"}
            self.wrapper_leaves = set(FALLBACK_WRAPPER_LEAVES)
            self.open_attributes = set(FALLBACK_OPEN_ATTRIBUTES)
            self.presets: dict[str, dict] = {}
            self.kinds: set[str] | None = None
            self.full_fact_id = FULL_FACT_ID_RE
            self.inline_roles = dict(FALLBACK_INLINE_ROLES)
            self.fact_field = re.compile(FALLBACK_FACT_FIELD)
            return

        directives = data.get("directives", [])
        self.containers = {d["name"] for d in directives if d.get("kind") == "container"}
        self.leaves = {d["name"] for d in directives if d.get("kind") == "leaf"}
        self.close_markers = {m["marker"]: m["closes"] for m in data.get("closeMarkers", [])}
        badges = data.get("badges", {})
        self.badge_types = set(badges.get("types", FALLBACK_BADGE_TYPES))
        self.badge_targets = {
            key: set(value) for key, value in badges.get("targets", {}).items() if value
        }
        self.attributes = {
            d["name"]: {a["name"]: a for a in d.get("attributes", [])} for d in directives
        }
        self.grids = {
            d["name"] for d in directives if ":::endcol" in d.get("closeMarkers", [])
        }
        # A directive may have both forms (`forms`); its `leaf.wraps` names the block it wraps.
        self.wrapper_leaves = {
            d["name"]
            for d in directives
            if "leaf" in d.get("forms", []) and (d.get("leaf") or {}).get("wraps") == "table"
        }
        self.leaves |= {d["name"] for d in directives if "leaf" in d.get("forms", [])}
        self.open_attributes = {d["name"] for d in directives if d.get("openAttributes")}
        self.presets = {
            name: preset
            for name, preset in (data.get("presets") or {}).items()
            if isinstance(preset, dict) and preset.get("use") in self.containers | self.leaves
        }
        docs_table = data.get("docsTable") or {}
        kinds = docs_table.get("kinds")
        self.kinds = set(kinds) if isinstance(kinds, dict) else None
        full = ((docs_table.get("bindings") or {}).get("id") or {}).get("full")
        try:
            self.full_fact_id = re.compile(full) if isinstance(full, str) else FULL_FACT_ID_RE
        except re.error:
            self.full_fact_id = FULL_FACT_ID_RE
        inline = data.get("inline")
        if isinstance(inline, dict) and isinstance(inline.get("roles"), list):
            self.inline_roles = {
                role["name"]: (tuple(role.get("attributes") or ()), role.get("emptyLabel", "required"))
                for role in inline["roles"]
                if isinstance(role, dict) and isinstance(role.get("name"), str)
            }
        else:
            self.inline_roles = dict(FALLBACK_INLINE_ROLES)
        field = ((inline or {}).get("fact") or {}).get("field") if isinstance(inline, dict) else None
        try:
            self.fact_field = re.compile(field if isinstance(field, str) else FALLBACK_FACT_FIELD)
        except re.error:
            self.fact_field = re.compile(FALLBACK_FACT_FIELD)

    @property
    def all_directives(self) -> set[str]:
        return self.containers | self.leaves


def load_spec(path: Path | None) -> Spec:
    try:
        with (path or DEFAULT_SPEC_PATH).open(encoding="utf-8") as handle:
            data = json.load(handle)
        if not isinstance(data, dict) or "directives" not in data:
            return Spec(None)
        return Spec(data)
    except (OSError, ValueError):
        return Spec(None)


FULL_FACT_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*:\S(.*\S)?$")
FROM_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*:(?:\S(?:.*\S)?)?$")
BOOLEAN_VALUES = {"", "true", "yes", "on", "false", "no", "off"}
TABLE_DELIMITER_RE = re.compile(r"^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$")
LIST_ITEM_RE = re.compile(r"^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:\s+|$)")
QUOTE_RE = re.compile(r"^ {0,3}>")
BLOCK_START_RE = re.compile(r"^ {0,3}(?:#{1,6}(?:\s|$)|>|```|~~~|(?:[-*+]|\d{1,9}[.)])\s|(?:\*\s*){3,}$|(?:-\s*){3,}$|(?:_\s*){3,}$|<)")
CELL_MARKER_RE = re.compile(r"^(:::[A-Za-z0-9_-]*|::[A-Za-z0-9_-]+)")
LINK_RE = re.compile(r"\[[^\]]+\]\(([^)]+)\)")
DIRECTIVE_RE = re.compile(r"^\s*::(?P<colons>:?)(?P<name>[A-Za-z0-9_-]+)\b(?P<rest>.*)$")
CLOSER_RE = re.compile(r"^\s*(?P<marker>:::(?:end|endcol|endsection)?)\s*$")
NESTED_MARKER_RE = re.compile(
    r"^\s*(?:(?P<list>(?:[-*+]|\d+[.)])\s+)|(?P<quote>>\s?))+(?P<marker>:{2,3}[A-Za-z0-9_-]*)"
)
ATTR_RE = re.compile(r"([A-Za-z][A-Za-z0-9_-]*)=(?:\"([^\"]*)\"|'([^']*)'|([^\s}]+))")
SHORTHAND_TOKEN_RE = re.compile(
    r"""^(?:[A-Za-z_][\w-]*=(?:"[^"]*"|'[^']*'|\S+)|#[\w-]+|\.[\w-]+)$"""
)
RELATED_LINK_LINE_RE = re.compile(r"^ ?(?:[-*+]|\d{1,9}[.)])\s+.*(?:\[|<[A-Za-z][A-Za-z0-9+.-]*:|https?://|www\.)")
TOKEN_RE = re.compile(r"""[^\s"']+(?:"[^"]*"|'[^']*')?[^\s"']*|"[^"]*"|'[^']*'""")


def strip_frontmatter(text: str) -> str:
    if not text.startswith("---\n"):
        return text
    end = text.find("\n---\n", 4)
    if end < 0:
        return text
    return text[end + 5 :]


FENCE_OPEN_RE = re.compile(r"^(`{3,}|~{3,})(.*)$")


def iter_content_lines(text: str, fences: list[dict] | None = None):
    """Lines with whether they are code (fence lines included).

    A fence closes on a line of the same character, at least as long as the
    opening run and with nothing after it (as in CommonMark), so a ````md
    fence can show ``` fences. Each fence is recorded in ``fences`` (its first
    line, language, meta and body) when a list is given.
    """
    fence: dict | None = None
    for index, line in enumerate(text.splitlines(), start=1):
        stripped = line.strip()
        if fence is not None:
            run = re.match(r"^(`+|~+)\s*$", stripped)
            if run and run.group(1)[0] == fence["char"] and len(run.group(1)) >= fence["length"]:
                fence = None
            elif fence is not None:
                fence["body"].append(line)
            yield index, line, True
            continue
        opening = FENCE_OPEN_RE.match(stripped)
        if opening and not (opening.group(1)[0] == "`" and "`" in opening.group(2)):
            info = opening.group(2).strip()
            lang, _, meta = info.partition(" ")
            fence = {
                "char": opening.group(1)[0],
                "length": len(opening.group(1)),
                "line": index,
                "indent": len(line) - len(line.lstrip(" ")),
                "lang": lang,
                "meta": meta.strip(),
                "body": [],
            }
            if fences is not None:
                fences.append(fence)
            yield index, line, True
            continue
        yield index, line, False


# Code fence meta (src/core/codeMeta.ts): the same tokens and messages as the renderer.
CODE_META_TOKEN_RE = re.compile(r"""\{[^}]*\}?|[^\s=]+=(?:"[^"]*"?|'[^']*'?|\{[^}]*\}?|\S*)|\S+""")
CODE_META_FLAGS = {"nolines", "terminal", "wrap"}
CODE_META_MAX_LINE = 10_000


def unknown_code_meta_message(token: str) -> str:
    return (
        f'Unknown code fence meta "{token}"; it is ignored. Known: title="…", {{lines}}, '
        "ins={lines}, del={lines}, wrap, nolines, terminal."
    )


def invalid_code_meta_message(token: str) -> str:
    return (
        f'Invalid line range "{token}" in code fence meta; write 1-based lines and ranges '
        "such as {3}, {1,3-5} or ins={6}. It is ignored."
    )


def unterminated_code_meta_message(token: str) -> str:
    return f'Unterminated quoted value in code fence meta "{token}"; it is ignored. Close the quote: title="…".'


def code_meta_range_ok(value: str) -> bool:
    match = re.fullmatch(r"\{([^}]*)\}", value)
    if not match:
        return False
    items = [item.strip() for item in match.group(1).split(",")]
    if not items or any(not item for item in items):
        return False
    for item in items:
        bounds = re.fullmatch(r"(\d+)(?:\s*-\s*(\d+))?", item)
        if not bounds:
            return False
        start = int(bounds.group(1))
        end = int(bounds.group(2)) if bounds.group(2) is not None else start
        if start < 1 or end < start or end > CODE_META_MAX_LINE:
            return False
    return True


def code_meta_reports(meta: str) -> list[tuple[str, str, str]]:
    """(code, message, severity) for each offending token of a fence's meta, in order."""
    reports: list[tuple[str, str, str]] = []
    for token in CODE_META_TOKEN_RE.findall(meta):
        if token.startswith("{"):
            if not code_meta_range_ok(token):
                reports.append(("invalid-code-meta", invalid_code_meta_message(token), "info"))
            continue
        key, equals, value = token.partition("=")
        if not equals:
            if token not in CODE_META_FLAGS:
                reports.append(("unknown-code-meta", unknown_code_meta_message(token), "info"))
            continue
        if key == "title":
            if value[:1] in {'"', "'"} and (len(value) < 2 or not value.endswith(value[0])):
                reports.append(("invalid-code-meta", unterminated_code_meta_message(token), "info"))
            continue
        if key in {"ins", "del"}:
            if not code_meta_range_ok(value):
                reports.append(("invalid-code-meta", invalid_code_meta_message(token), "info"))
            continue
        reports.append(("unknown-code-meta", unknown_code_meta_message(key or token), "info"))
    return reports


# Usage synopses (src/directives/usageSynopsis.ts).
USAGE_EMPTY_MESSAGE = (
    "Usage block has no synopsis. Write it as ::usage[command <arg> [--option <value>]] or in a usage fence."
)
USAGE_UNBALANCED_MESSAGE = 'Usage synopsis has an unbalanced "[", "]" or "<"; it renders as plain code.'
ASCII_PUNCTUATION = set("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~")


def usage_balanced(source: str, escapes: bool) -> bool:
    text = re.sub(r"\s+", " ", source).strip()
    depth = 0
    index = 0
    while index < len(text):
        char = text[index]
        if escapes and char == "\\" and index + 1 < len(text) and text[index + 1] in ASCII_PUNCTUATION:
            index += 2
            continue
        if char == "[":
            depth += 1
        elif char == "]":
            if depth == 0:
                return False
            depth -= 1
        elif char == "<":
            end = text.find(">", index + 1)
            if end < 0:
                return False
            index = end
        index += 1
    return depth == 0


def usage_report(synopses: list[str], escapes: bool) -> tuple[str, str] | None:
    """The usage block's diagnostic (code, message), if any."""
    if not synopses:
        return "usage-empty", USAGE_EMPTY_MESSAGE
    if any(not usage_balanced(synopsis, escapes) for synopsis in synopses):
        return "usage-unbalanced", USAGE_UNBALANCED_MESSAGE
    return None


def usage_fence_synopses(body: list[str]) -> list[str]:
    """Synopses of a usage fence: blank lines separate them, newlines inside one are spaces."""
    synopses: list[str] = []
    current: list[str] = []
    for line in body + [""]:
        if line.strip():
            current.append(line)
        elif current:
            synopses.append(re.sub(r"\s+", " ", " ".join(current)).strip())
            current = []
    return [synopsis for synopsis in synopses if synopsis]


def read_label(rest: str) -> tuple[str | None, str] | None:
    """A leading balanced [label] as written, and the text after it; None when it never closes."""
    text = rest.lstrip()
    if not text.startswith("["):
        return None, text
    depth = 0
    index = 0
    while index < len(text):
        char = text[index]
        if char == "\\":
            index += 2
            continue
        if char == "[":
            depth += 1
        elif char == "]":
            depth -= 1
            if depth == 0:
                return text[1:index], text[index + 1 :]
        index += 1
    return None


def parse_attrs(rest: str) -> dict[str, str]:
    attrs: dict[str, str] = {}
    for match in ATTR_RE.finditer(rest):
        attrs[match.group(1)] = next(value for value in match.groups()[1:] if value is not None)
    return attrs


def attribute_block(rest: str) -> str:
    """The text inside the first {…} after an optional [label] (empty when there is none)."""
    after_label = strip_label(rest) or ""
    if not after_label.startswith("{"):
        return ""
    end = after_label.rfind("}")
    return after_label[1:end] if end > 0 else after_label[1:]


def parse_extra_attrs(rest: str) -> dict[str, str]:
    """`#id` and bare boolean keys of a {…} block (values: id, "true")."""
    block = attribute_block(rest)
    without_values = re.sub(r"""=(?:"[^"]*"|'[^']*'|[^\s}]+)""", "=", block)
    attrs: dict[str, str] = {}
    for token in without_values.split():
        if token.startswith("#") and len(token) > 1:
            attrs["id"] = token[1:]
        elif re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", token):
            attrs[token] = "true"
    return attrs


def slug_part(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", re.sub(r"[\'\"]", "", value.strip().lower())).strip("-")


def split_cells(line: str) -> list[str]:
    """Cells of a pipe-table row (a backslash-escaped pipe stays in its cell)."""
    text = line.strip()
    if text.startswith("|"):
        text = text[1:]
    if text.endswith("|") and not text.endswith("\\|"):
        text = text[:-1]
    return [cell.strip() for cell in re.split(r"(?<!\\)\|", text)]


def cell_text(cell: str) -> str:
    """A cell's comparable text, roughly: code marks and escapes removed, whitespace collapsed."""
    return re.sub(r"\s+", " ", cell.replace("`", "").replace("\\", "")).strip()


def collect_attr_text(lines: list[tuple[int, str, bool]], start_index: int, rest: str) -> str:
    if "{" not in rest or "}" in rest:
        return rest

    parts = [rest]
    for _, next_line, in_fence in lines[start_index + 1 :]:
        if in_fence:
            break
        parts.append(next_line)
        if "}" in next_line:
            break
    return "\n".join(parts)


def strip_label(rest: str) -> str | None:
    """Removes a balanced leading [label]; None when the label never closes."""
    text = rest.lstrip()
    if not text.startswith("["):
        return text
    depth = 0
    index = 0
    while index < len(text):
        char = text[index]
        if char == "\\":
            index += 2
            continue
        if char == "[":
            depth += 1
        elif char == "]":
            depth -= 1
            if depth == 0:
                return text[index + 1 :].lstrip()
        index += 1
    return None


def unexpected_text(rest: str) -> str | None:
    """Text after a container marker that is not a label, {…} block or key=value tokens."""
    after_label = strip_label(rest)
    if after_label is None or not after_label or after_label.startswith("{"):
        return None
    tokens = TOKEN_RE.findall(after_label)
    if tokens and all(SHORTHAND_TOKEN_RE.match(token) for token in tokens):
        return None
    return after_label


def check_attributes(
    spec: Spec, name: str, attrs: dict[str, str], where: str, warnings: list[str]
) -> None:
    known = spec.attributes.get(name)
    if not known:
        return
    for attr, value in attrs.items():
        definition = known.get(attr)
        if definition is None:
            if name not in spec.open_attributes:
                warnings.append(f"{where}: unknown attribute on {name}: {attr}")
            continue
        values = definition.get("values")
        # Booleans are not checked: the renderer reads any other value as false without a warning.
        if definition.get("type") == "enum" and values and value not in values:
            warnings.append(f"{where}: unsupported {attr} value for {name}: {value}")


EXCHANGE_NEEDS_PAIR_MESSAGE = (
    "Directive \"exchange\" pairs a request with its responses: it needs at least two code blocks "
    "directly inside it (it renders the ones it has)."
)


def close_frames(stack: list[dict], marker: str, spec: Spec) -> list[dict]:
    """Pops the frames the marker closes (innermost last); empty when it closes nothing."""
    closes = spec.close_markers.get(marker)
    if closes == "innermost":
        return [stack.pop()] if stack else []
    wanted = spec.grids if closes == "grid" else {"section"}
    for index in range(len(stack) - 1, -1, -1):
        if stack[index]["name"] in wanted:
            closed = stack[index:]
            del stack[index:]
            return closed
    return []


class Finding:
    def __init__(self, path: Path, line: int | None, message: str, code: str | None = None, severity: str = "warning"):
        self.path = path
        self.line = line
        self.message = message
        self.code = code
        # `info` findings are hints: printed, but they never make the check fail.
        self.severity = severity

    def __str__(self) -> str:
        message = f"info: {self.message}" if self.severity == "info" else self.message
        return f"{self.path}:{self.line}: {message}" if self.line else f"{self.path}: {message}"

    def to_json(self) -> dict:
        return {
            "path": str(self.path),
            "line": self.line,
            "code": self.code,
            "message": self.message,
            "severity": self.severity,
        }


def expand_preset(spec: Spec, name: str, attrs: dict[str, str]) -> tuple[str, dict[str, str]]:
    preset = spec.presets.get(name)
    if not preset:
        return name, attrs
    merged = {key: str(value).lower() if isinstance(value, bool) else str(value) for key, value in (preset.get("attributes") or {}).items()}
    merged.update(attrs)
    return preset["use"], merged


def is_valid_container_line(spec: Spec, line: str) -> bool:
    """A whole line the layout compiler accepts as a container marker (open or close)."""
    if CLOSER_RE.match(line) and line.strip() in spec.close_markers:
        return True
    match = DIRECTIVE_RE.match(line)
    if not match or not match.group("colons"):
        return False
    name, _ = expand_preset(spec, match.group("name"), {})
    return name in spec.containers and unexpected_text(match.group("rest")) is None


def is_table_start(lines: list[tuple[int, str, bool]], index: int) -> bool:
    if index + 1 >= len(lines):
        return False
    _, line, in_fence = lines[index]
    _, following, following_fence = lines[index + 1]
    return (
        not in_fence
        and not following_fence
        and "|" in line
        and not line.startswith("    ")
        and bool(TABLE_DELIMITER_RE.match(following))
        and "-" in following
    )


# Inline directives (`:name[label]{attributes}`): the rules are the spec's
# inline.recognition, applied to raw source lines.
ASCII_PUNCTUATION = set("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~")
INLINE_BOUNDARY_RE = re.compile(r"[A-Za-z0-9_:]")
# List and blockquote prefixes before a line's content: a marker there is still a marker line.
CONTAINER_PREFIX_RE = re.compile(r"^(?:\s*(?:>|[-+*]|\d{1,9}[.)])(?=\s|$))*\s*")
HTML_TAG_RE = re.compile(
    r"<(?:[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:[^\s\"'=<>`]+|'[^']*'|\"[^\"]*\"))?)*\s*/?"
    r"|/[A-Za-z][A-Za-z0-9-]*\s*|!--.*?--|\?.*?\?|![A-Za-z][^>]*|!\[CDATA\[.*?\]\])>"
)
AUTOLINK_RE = re.compile(r"<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*>|<[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*>")
BARE_URL_RE = re.compile(r"(?:https?://|www\.)[^\s<]*", re.IGNORECASE)
LINK_DEFINITION_RE = re.compile(r"^ {0,3}\[(?!\^)((?:[^\]\\]|\\.)+)\]:")
FOOTNOTE_DEFINITION_RE = re.compile(r"^ {0,3}\[\^([^\]]+)\]:")
HTML_BLOCK_STARTS = [
    (re.compile(r"^ {0,3}<(?:script|pre|style|textarea)(?:\s|>|$)", re.IGNORECASE), re.compile(r"</(?:script|pre|style|textarea)>", re.IGNORECASE)),
    (re.compile(r"^ {0,3}<!--"), re.compile(r"-->")),
    (re.compile(r"^ {0,3}<\?"), re.compile(r"\?>")),
    (re.compile(r"^ {0,3}<![A-Za-z]"), re.compile(r">")),
    (re.compile(r"^ {0,3}<!\[CDATA\["), re.compile(r"\]\]>")),
]
HTML_BLOCK_NAMES = (
    "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|"
    "fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|"
    "main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|"
    "title|tr|track|ul"
)
HTML_BLOCK_6_RE = re.compile(rf"^ {{0,3}}</?(?:{HTML_BLOCK_NAMES})(?:\s|/?>|$)", re.IGNORECASE)
HTML_BLOCK_7_RE = re.compile(
    r"^ {0,3}(?:<[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:[^\s\"'=<>`]+|'[^']*'|\"[^\"]*\"))?)*\s*/?>"
    r"|</[A-Za-z][A-Za-z0-9-]*\s*>)\s*$"
)


def normalize_label(value: str) -> str:
    return re.sub(r"\s+", " ", value.strip()).lower()


def image_end(segment: str, start: int) -> int:
    """End of an image `![alt](destination)` starting at `start` (balanced alt brackets), or -1."""
    depth = 0
    index = start + 1
    while index < len(segment):
        char = segment[index]
        if char == "\\":
            index += 2
            continue
        if char == "[":
            depth += 1
        elif char == "]":
            depth -= 1
            if depth == 0:
                break
        index += 1
    if depth != 0 or not segment.startswith("(", index + 1):
        return -1
    close = segment.find(")", index + 2)
    return close + 1 if close > 0 else -1


def inline_mask(segment: str) -> list[bool]:
    """Characters that are not prose: code spans, raw HTML tags and comments, autolinks, bare URLs."""
    mask = [False] * len(segment)
    index = 0
    while index < len(segment):
        char = segment[index]
        if char == "\\" and index + 1 < len(segment) and segment[index + 1] in ASCII_PUNCTUATION:
            index += 2
            continue
        if char == "`":
            run = 1
            while index + run < len(segment) and segment[index + run] == "`":
                run += 1
            closer = re.compile(rf"(?<!`)`{{{run}}}(?!`)")
            match = closer.search(segment, index + run)
            if match:
                for position in range(index, match.end()):
                    mask[position] = True
                index = match.end()
            else:
                index += run
            continue
        if char == "<":
            match = AUTOLINK_RE.match(segment, index) or HTML_TAG_RE.match(segment, index)
            if match:
                for position in range(index, match.end()):
                    mask[position] = True
                index = match.end()
                continue
        if char == "!" and segment.startswith("![", index):
            end = image_end(segment, index)
            if end > 0:
                # Image alt text is not prose (the renderer keeps it as an attribute).
                for position in range(index, end):
                    mask[position] = True
                index = end
                continue
        if char in "hHwW" and (index == 0 or segment[index - 1] in " \t*_~(\"'"):
            match = BARE_URL_RE.match(segment, index)
            if match:
                for position in range(index, match.end()):
                    mask[position] = True
                index = match.end()
                continue
        index += 1
    return mask


def find_attribute_block_end(text: str, start: int) -> int:
    """Index of the `}` closing the `{` at `start` (quotes group, backslashes escape inside quotes), or -1."""
    depth = 0
    escaped = False
    quote = None
    for index in range(start, len(text)):
        char = text[index]
        if escaped:
            escaped = False
            continue
        if char == "\\" and quote:
            escaped = True
            continue
        if char in "\"'" and quote is None:
            quote = char
            continue
        if char == quote:
            quote = None
            continue
        if quote:
            continue
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return index
    return -1


def parse_inline_attrs(block: str) -> dict[str, str]:
    """Attributes of a `{…}` block (its content): key=value, bare keys, #id, .class."""
    attrs = parse_attrs(block)
    without_values = re.sub(r"""=(?:"[^"]*"|'[^']*'|[^\s}]+)""", "=", block)
    for token in without_values.split():
        if token.startswith("#") and len(token) > 1:
            attrs.setdefault("id", token[1:])
        elif token.startswith(".") and len(token) > 1:
            attrs.setdefault("class", token[1:])
        elif re.fullmatch(r"[A-Za-z_][\w-]*", token):
            attrs.setdefault(token, "true")
    return attrs


def inline_label_text(label: str) -> str:
    """Roughly the label's plain text: code marks, escapes and emphasis markers removed."""
    text = re.sub(r"\\(.)", r"\1", label)
    return re.sub(r"\s+", " ", re.sub(r"[`*_~]", "", re.sub(r"<[^>]*>", "", text))).strip()


def scan_inline_segment(
    spec: Spec,
    line: str,
    start: int,
    end: int,
    can_continue: bool,
    definitions: set[str],
    report,
) -> None:
    """Checks the inline directives of `line[start:end]` (a line of prose, or one table cell)."""
    segment = line[start:end]
    mask = inline_mask(segment)
    names = "|".join(re.escape(name) for name in sorted(spec.inline_roles, key=len, reverse=True))
    if not names:
        return
    role_re = re.compile(rf":({names})\[")
    consumed = -1
    for match in role_re.finditer(segment):
        at = match.start()
        if at < consumed or any(mask[at : match.end()]):
            continue
        absolute = start + at
        backslashes = 0
        while absolute - backslashes - 1 >= 0 and line[absolute - backslashes - 1] == "\\":
            backslashes += 1
        if backslashes % 2 == 1:
            continue
        if absolute > 0 and INLINE_BOUNDARY_RE.match(line[absolute - 1]):
            continue
        role = match.group(1)
        depth = 1
        index = match.end()
        close = -1
        while index < len(segment):
            if mask[index]:
                index += 1
                continue
            char = segment[index]
            if char == "\\" and index + 1 < len(segment) and segment[index + 1] in ASCII_PUNCTUATION:
                index += 2
                continue
            if char == "[":
                depth += 1
            elif char == "]":
                depth -= 1
                if depth == 0:
                    close = index
                    break
            index += 1
        if close < 0:
            if not can_continue:
                report(f"inline directive :{role}[ has no closing ]; it renders as text", "malformed-inline-directive")
            continue
        label = segment[match.end() : close]
        after = segment[close + 1 :]
        # `[label](url)` and `[label]` naming a link definition are links, not directives.
        if after.startswith("(") and ")" in after:
            continue
        if not after.startswith("{") and normalize_label(label) in definitions:
            continue
        attrs: dict[str, str] = {}
        if after.startswith("{") and not mask[close + 1]:
            block_end = find_attribute_block_end(segment, close + 1)
            if block_end < 0:
                report(f"inline directive :{role} has a {{…}} block that does not close on its line; it renders as text", "malformed-inline-directive")
                continue
            attrs = parse_inline_attrs(segment[close + 2 : block_end])
            consumed = block_end + 1
        allowed, empty = spec.inline_roles[role]
        text = inline_label_text(label)
        if not text and empty == "required":
            report(f"inline directive :{role}[] needs a label; it renders as text", "empty-inline-label")
            continue
        for attr in attrs:
            if attr not in allowed:
                report(f"unknown attribute on :{role}: {attr}", "unknown-inline-attribute")
        if role == "fact":
            fact_id = attrs.get("id", "").strip()
            field = attrs.get("field")
            valid = True
            if not fact_id:
                valid = False
                report('invalid binding: :fact needs id="<source>:<id>"', "invalid-binding")
            elif not spec.full_fact_id.match(fact_id):
                valid = False
                report(f'invalid binding: :fact id "{fact_id}" must be a full fact id "<source>:<id>"', "invalid-binding")
            if field is not None and not spec.fact_field.match(field.strip()):
                valid = False
                report(f'invalid binding: :fact field "{field}" must be a field name', "invalid-binding")
            if valid and not text:
                report(f'blank :fact "{fact_id}" (pmdocs facts fill writes it)', "blank-fact", "info")


def check_inline_directives(lines: list[tuple[int, str, bool]], spec: Spec, report) -> None:
    """Inline directives on every prose line (see inline.recognition in the spec)."""
    if not any(":" in line and "[" in line for _, line, _ in lines):
        return
    definitions = {normalize_label(match.group(1)) for _, line, in_fence in lines if not in_fence for match in [LINK_DEFINITION_RE.match(line)] if match}
    # `[^note]` naming a footnote definition is a footnote reference, not a label.
    definitions |= {f"^{normalize_label(match.group(1))}" for _, line, in_fence in lines if not in_fence for match in [FOOTNOTE_DEFINITION_RE.match(line)] if match}
    html_end: re.Pattern | None = None
    html_until_blank = False
    in_table = False
    in_list = False
    skip_attr_lines = False
    previous_blank = True

    for index, (line_no, line, in_fence) in enumerate(lines):
        blank = not line.strip()
        following = lines[index + 1] if index + 1 < len(lines) else None
        paragraph_ends = following is None or not following[1].strip() or following[2] or following[1].lstrip().startswith("::")

        def emit(message: str, code: str, severity: str = "warning") -> None:
            report(line_no, message, code, severity)

        if in_fence:
            in_table = False
            previous_blank = blank
            continue
        if skip_attr_lines:
            skip_attr_lines = "}" not in line
            previous_blank = False
            continue
        if html_end is not None:
            if html_end.search(line):
                html_end = None
            previous_blank = blank
            continue
        if html_until_blank:
            html_until_blank = not blank
            previous_blank = blank
            continue
        if blank:
            in_table = False
            previous_blank = True
            continue

        stripped = line.lstrip()
        if CONTAINER_PREFIX_RE.sub("", line, count=1).startswith("::"):
            # A directive marker line; a multi-line {…} block continues it.
            skip_attr_lines = "{" in line and "}" not in line
            in_table = False
            previous_blank = False
            continue

        started = next((end for begin, end in HTML_BLOCK_STARTS if begin.match(line)), None)
        if started is not None:
            html_end = None if started.search(line, line.find("<") + 1) else started
            previous_blank = False
            continue
        if HTML_BLOCK_6_RE.match(line) or (previous_blank and HTML_BLOCK_7_RE.match(line)):
            html_until_blank = True
            previous_blank = False
            continue

        if LIST_ITEM_RE.match(line):
            in_list = True
        elif previous_blank and not line.startswith((" ", "\t")):
            in_list = False
        if previous_blank and not in_list and (line.startswith("    ") or line.startswith("\t")):
            previous_blank = False
            continue  # an indented code block
        if LINK_DEFINITION_RE.match(line):
            previous_blank = False
            continue

        if not in_table and is_table_start(lines, index):
            in_table = True
        elif in_table and TABLE_DELIMITER_RE.match(line) and "-" in line:
            previous_blank = False
            continue
        elif in_table and BLOCK_START_RE.match(line) and not stripped.startswith("|"):
            in_table = False

        if in_table:
            # Cells split at unescaped "|"; each one is scanned on its own.
            bounds = [match.start() for match in re.finditer(r"(?<!\\)\|", line)]
            edges = [-1, *bounds, len(line)]
            for left, right in zip(edges, edges[1:]):
                if right - left > 1:
                    scan_inline_segment(spec, line, left + 1, right, False, definitions, emit)
            previous_blank = False
            continue

        start = 0
        footnote = FOOTNOTE_DEFINITION_RE.match(line)
        if footnote:
            start = footnote.end()
        scan_inline_segment(spec, line, start, len(line), not paragraph_ends, definitions, emit)
        previous_blank = False


def check_file(path: Path, spec: Spec | None = None, fragment: bool = False) -> list[Finding]:
    spec = spec or load_spec(None)
    text = path.read_text(encoding="utf-8")
    body = strip_frontmatter(text)
    offset = len(text[: len(text) - len(body)].splitlines()) if body is not text else 0
    fences: list[dict] = []
    lines = list(iter_content_lines(body, fences))
    fence_starts = {fence["line"]: fence for fence in fences}
    findings: list[Finding] = []
    h1_count = 0
    # (name, line, attributes, state)
    stack: list[dict] = []
    in_table = False
    table: dict | None = None
    list_open = False  # inside a list item (its content or a lazy paragraph)
    list_paragraph = False  # a list item's paragraph is open (lazy lines continue it)
    quote_paragraph = False
    previous_blank = True
    entries_with_children: set[int] = set()
    skip_until = -1

    def report(line_no: int | None, message: str, code: str | None = None, severity: str = "warning") -> None:
        findings.append(Finding(path, line_no + offset if line_no else None, message, code, severity))

    def finish_frame(frame: dict) -> None:
        """Checks of a container that closes (explicitly, by a parent closing, or at the end)."""
        if frame["name"] == "related" and not frame.get("links"):
            report(frame["line"], 'related has no list of links; its content is rendered as is (write "- [Title](/path) Description.")', "related-no-links")
        if frame["name"] == "index" and frame.get("content"):
            report(frame["line"], "index contains authored content; it is rendered after the generated index (close :::index on the next line)", "index-has-content")

    def nearest(name: str) -> dict | None:
        for frame in reversed(stack):
            if frame["name"] == name:
                return frame
        return None

    def check_bindings(attrs: dict[str, str], line_no: int) -> str | None:
        """from/keep/omit/complete of a docs-table; returns the valid from."""
        source = attrs.get("from")
        valid_from = None
        if source is not None:
            if FROM_RE.match(source.strip()):
                valid_from = source.strip()
            else:
                report(line_no, f'invalid binding: from="{source}" must be "<source>:" or "<source>:<prefix>"', "invalid-binding")
        keep = attrs.get("keep")
        if keep is not None:
            for item in (part.strip() for part in keep.split(",")):
                colon = item.rfind(":")
                if colon <= 0 or colon == len(item) - 1 or not item[:colon].strip() or not item[colon + 1 :].strip():
                    report(line_no, f'invalid binding: keep item "{item}" must be "<row key>:<field>"', "invalid-binding")
        omit = attrs.get("omit")
        if omit is not None:
            if any(not part.strip() for part in omit.split(",")):
                report(line_no, f'invalid binding: omit="{omit}" has an empty item', "invalid-binding")
            if source is None:
                report(line_no, "invalid binding: omit needs from on the same table", "invalid-binding")
        complete = attrs.get("complete")
        if complete is not None:
            value = complete.strip().lower()
            if value not in BOOLEAN_VALUES:
                report(line_no, f'invalid binding: complete="{complete}" must be true or false', "invalid-binding")
            elif value in {"", "true", "yes", "on"} and source is None:
                report(line_no, "invalid binding: complete needs from on the same table", "invalid-binding")
        return valid_from

    def check_fact(value: str, valid_from: str | None, inside_table: bool, line_no: int, what: str) -> None:
        trimmed = value.strip()
        if trimmed == "-":
            # The unbound marker: a row the author adds on purpose (never bound, never reported).
            return
        if not trimmed:
            report(line_no, f"invalid binding: fact of {what} is empty", "invalid-binding")
        elif ":" in trimmed:
            if not spec.full_fact_id.match(trimmed):
                report(line_no, f'invalid binding: fact "{trimmed}" of {what} must be "<source>:<id>" or relative to from', "invalid-binding")
        elif not valid_from:
            detail = "the table has no valid from" if inside_table else "a standalone entry needs a full <source>:<id>"
            report(line_no, f'invalid binding: fact "{trimmed}" of {what} is relative but {detail}', "invalid-binding")

    def check_id(attrs: dict[str, str], name: str, line_no: int) -> None:
        value = attrs.get("id")
        if value is None or not value.strip():
            return
        slug = slug_part(value)
        if not slug:
            report(line_no, f'id "{value}" on {name} has no letters or digits; a generated id is used', "invalid-id")
            return
        final = slug if re.match(r"[a-z]", slug) else f"id-{slug}"
        if final != value.strip():
            report(line_no, f'id "{value}" on {name} is used as "{final}" (lowercase letters, digits and "-", starting with a letter)', "invalid-id")

    def open_table(line_no: int, header: str) -> None:
        nonlocal table
        frame = stack[-1] if stack else None
        owner = None
        if pending_leaf is not None:
            owner = pending_leaf
        elif frame and frame["name"] == "docs-table":
            frame["tables"] += 1
            if frame["tables"] == 2:
                report(line_no, "docs-table holds more than one pipe table; rows come from the first", "docs-table-multiple-tables")
            if frame["tables"] == 1:
                owner = frame
        cells = [cell_text(cell).lower() for cell in split_cells(header)]
        table = {
            "owner": owner,
            "fact": [i for i, cell in enumerate(cells) if i > 0 and cell == "fact"],
        }

    pending_leaf: dict | None = None
    closed_frames: list[dict] = []

    for index, (line_no, line, in_fence) in enumerate(lines):
        if index <= skip_until:
            continue

        blank = not line.strip()

        # Anything but the closer inside an index (after its attribute block) is authored content.
        top = stack[-1] if stack else None
        if top and top["name"] == "index" and not blank and index > top["attr_end"] and (in_fence or not CLOSER_RE.match(line)):
            top["content"] = True

        if in_fence:
            fence = fence_starts.get(line_no)
            # A code fence directly inside :::exchange is one of its panes (a usage fence is not code).
            if fence and stack and stack[-1]["name"] == "exchange" and fence["lang"] != "usage" and not list_open and fence["indent"] <= 3:
                stack[-1]["fences"] = stack[-1].get("fences", 0) + 1
            in_table = False
            previous_blank = blank
            continue

        where = f"{path}:{line_no + offset}"
        column0_marker = line.startswith(":::") and is_valid_container_line(spec, line)

        # Tables: rows continue until a blank line, another block, or a swallowed marker.
        if in_table:
            if blank or column0_marker or (BLOCK_START_RE.match(line) and not line.lstrip().startswith("|")):
                in_table = False
                table = None
                pending_leaf = None
            else:
                cells = split_cells(line)
                for cell in cells:
                    marker = CELL_MARKER_RE.match(cell)
                    if marker:
                        report(line_no, f"directive marker {marker.group(1)} inside a table renders as text; directives must start a top-level line", "nested-directive-marker")
                if table and table["owner"] is not None:
                    owner = table["owner"]
                    for column in table["fact"]:
                        value = cell_text(cells[column]) if column < len(cells) else ""
                        if value:
                            check_fact(value, owner.get("from"), True, line_no, f'"{cell_text(cells[0])}"')
                previous_blank = False
                continue

        if blank:
            list_paragraph = False
            quote_paragraph = False
            previous_blank = True
            continue

        if re.match(r"^# ", line):
            h1_count += 1

        for target in LINK_RE.findall(line):
            if target.startswith(("http://", "https://", "mailto:", "#")):
                continue
            if target.endswith(".md") or ".md#" in target:
                report(line_no, f"internal docs link should not target .md source: {target}")
            elif not target.startswith("/"):
                report(line_no, f"internal docs link should be root-relative: {target}")

        # List and blockquote context (markers there render as text).
        indented = len(line) - len(line.lstrip(" ")) >= 1
        if LIST_ITEM_RE.match(line):
            list_open = True
            list_paragraph = True
            quote_paragraph = False
        elif QUOTE_RE.match(line):
            quote_paragraph = True
            list_paragraph = False
        elif list_open and (indented and not previous_blank or len(line) - len(line.lstrip(" ")) >= 2):
            list_paragraph = not previous_blank or list_paragraph
            nested_marker = re.match(r"^\s*(:{2,3}[A-Za-z0-9_-]*)", line)
            if nested_marker and (line.lstrip().startswith(":::") or re.match(r"^\s*::[A-Za-z0-9_-]", line)):
                report(line_no, f"directive marker {nested_marker.group(1)} inside a list item renders as text; directives must start a top-level line", "nested-directive-marker")
                previous_blank = False
                continue
        elif (list_paragraph or quote_paragraph) and not column0_marker:
            # A lazy continuation line: a marker here that is not a valid container line stays text.
            container = "list item" if list_paragraph else "blockquote"
            marker = re.match(r"^(:{2,3}[A-Za-z0-9_-]*)", line)
            if marker and (line.startswith(":::") or re.match(r"^::[A-Za-z0-9_-]", line)):
                report(line_no, f"directive marker {marker.group(1)} inside a {container} renders as text; directives must start a top-level line", "nested-directive-marker")
            previous_blank = False
            continue
        else:
            list_open = False
            list_paragraph = False
            quote_paragraph = False

        previous_blank = False

        nested = NESTED_MARKER_RE.match(line)
        if nested:
            container = "blockquote" if nested.group("quote") else "list item"
            report(
                line_no,
                f"directive marker {nested.group('marker')} inside a {container} "
                "renders as text; directives must start a top-level line",
                "nested-directive-marker",
            )
            continue

        if is_table_start(lines, index):
            open_table(line_no, line)
            in_table = True
            skip_until = index + 1
            continue

        if LIST_ITEM_RE.match(line) or QUOTE_RE.match(line):
            # A top-level list item of a related block that starts with (or holds) a link.
            if stack and stack[-1]["name"] == "related" and RELATED_LINK_LINE_RE.match(line):
                stack[-1]["links"] = True
            continue

        closer = CLOSER_RE.match(line)
        if closer:
            marker = closer.group("marker")
            closed = close_frames(stack, marker, spec)
            closed_frames.extend(closed)
            if not closed:
                report(line_no, f"closing marker {marker} has no open directive to close", "stray-directive-close")
            for frame in reversed(closed):
                finish_frame(frame)
            continue

        match = DIRECTIVE_RE.match(line)
        if not match:
            continue

        written = match.group("name")
        is_container = bool(match.group("colons"))
        rest = match.group("rest")
        attr_text = collect_attr_text(lines, index, rest)
        raw_attrs = {**parse_extra_attrs(attr_text), **parse_attrs(attr_text)}
        name, attrs = expand_preset(spec, written, raw_attrs)

        if name not in spec.all_directives:
            report(line_no, f"unsupported Payload Markdown directive: {written}")
            continue

        is_wrapper_leaf = not is_container and name in spec.wrapper_leaves
        if name in spec.leaves and is_container and name not in spec.containers:
            report(line_no, f"leaf directive should use two colons: {written}")
        if name in spec.containers and not is_container and not is_wrapper_leaf:
            report(line_no, f"container directive should use three colons: {written}")

        if is_container and name in spec.containers:
            extra = unexpected_text(rest)
            if extra is not None:
                preview = extra if len(extra) <= 40 else f"{extra[:40]}…"
                report(
                    line_no,
                    f"unexpected text after :::{written}: {preview!r}; attributes must be "
                    "wrapped in {…} (the line renders as text)",
                )
                continue

        attribute_warnings: list[str] = []
        check_attributes(spec, name, parse_attrs(attr_text), where, attribute_warnings)
        for warning in attribute_warnings:
            report(line_no, warning[len(where) + 2 :])

        attr_end = index
        if "{" in rest and "}" not in rest:
            for later in range(index + 1, len(lines)):
                attr_end = later
                if "}" in lines[later][1]:
                    break

        if name == "button" and "href" not in attrs:
            report(line_no, "button directive should include href")
        if name == "badge":
            badge_type = attrs.get("type")
            target = attrs.get("target")
            src = attrs.get("src", "")
            if "src" in attrs and not src.startswith("https://img.shields.io/"):
                report(line_no, "badge src must use https://img.shields.io")
            if not badge_type and "path" not in attrs and "src" not in attrs:
                report(line_no, "badge directive should include type, path, or Shields src")
            if badge_type and badge_type not in spec.badge_types:
                report(line_no, f"unsupported badge type: {badge_type}")
            if badge_type in spec.badge_targets and target not in spec.badge_targets[badge_type]:
                report(line_no, f"unsupported badge target for {badge_type}: {target}")
            if badge_type in {"npm", "debian", "apt"} and "package" not in attrs:
                report(line_no, f"{badge_type} badge should include package")
            if badge_type == "github" and "repo" not in attrs:
                report(line_no, "github badge should include repo")
            if badge_type == "github" and target == "workflow" and "workflow" not in attrs:
                report(line_no, "github workflow badge should include workflow")
            if badge_type == "static":
                for required in ("label", "message", "color"):
                    if required not in attrs:
                        report(line_no, f"static badge should include {required}")
        if name == "usage" and not is_container:
            label = read_label(rest)
            synopsis = (label[0] or "").strip() if label else ""
            found = usage_report([synopsis] if synopsis else [], True)
            if found:
                report(line_no, found[1], found[0])
        if name == "tab" and "value" not in attrs:
            report(line_no, "tab directive should include a stable value")
        if name == "tabs" and "sync" in attrs and attrs["sync"].strip() in {"", "true"}:
            report(line_no, 'tabs sync needs a non-empty key, for example sync="os"; the attribute is ignored', "invalid-tabs-sync")
        if name == "card" and attrs.get("linkScope") == "full":
            report(line_no, 'use card linkScope="title" when the body may contain links')

        frame_state: dict = {"name": name, "line": line_no, "tables": 0, "attr_end": attr_end}

        if name in {"related", "index", "exchange"} and is_container:
            check_id(attrs, name, line_no)

        if name == "docs-table":
            kind = attrs.get("kind")
            if kind is not None and kind.strip() and spec.kinds is not None and kind.strip() not in spec.kinds:
                report(line_no, f'unknown kind "{kind.strip()}" on docs-table', "unknown-kind")
            check_id(attrs, "docs-table", line_no)
            frame_state["from"] = check_bindings(attrs, line_no)

        if name == "entry" and is_container:
            table_frame = nearest("docs-table")
            parent = stack[-1] if stack else None
            if not table_frame and parent and parent["name"] == "entry" and parent["line"] not in entries_with_children:
                entries_with_children.add(parent["line"])
                report(parent["line"], "entry has child entries but is not inside a docs-table; they render as separate blocks", "entry-outside-table-with-children")
            check_id(attrs, "entry", line_no)
            if "fact" in attrs:
                check_fact(attrs["fact"], table_frame.get("from") if table_frame else None, bool(table_frame), line_no, "an entry")

        if is_wrapper_leaf:
            # The one-line form applies to the pipe table that comes next (a blank line between is fine).
            following = attr_end + 1
            while following < len(lines) and not lines[following][1].strip() and not lines[following][2]:
                following += 1
            if following < len(lines) and is_table_start(lines, following):
                pending_leaf = frame_state
            else:
                report(line_no, '"::docs-table" must be directly above a pipe table; the line is rendered as text', "docs-table-no-table")
            continue

        if is_container and name in spec.containers:
            if name in spec.grids:
                # Opening a grid closes a grid that is open inside the nearest section.
                names = [frame["name"] for frame in stack]
                sections = [i for i, frame_name in enumerate(names) if frame_name == "section"]
                grids = [i for i, frame_name in enumerate(names) if frame_name in spec.grids]
                if sections and grids and grids[-1] > sections[-1]:
                    closed_frames.extend(stack[grids[-1] :])
                    for frame in reversed(stack[grids[-1] :]):
                        finish_frame(frame)
                    del stack[grids[-1] :]
            stack.append(frame_state)

    for frame in reversed(stack):
        finish_frame(frame)
    for frame in stack:
        report(frame["line"], f"unclosed directive :::{frame['name']} (closed automatically at the end)", "unclosed-directive")
    for frame in [frame for frame in closed_frames + stack if frame["name"] == "exchange"]:
        if frame.get("fences", 0) < 2:
            report(frame["line"], EXCHANGE_NEEDS_PAIR_MESSAGE, "exchange-needs-pair")

    # Code fences: usage blocks, and meta (each distinct message once per file, at its first fence).
    seen_meta: set[str] = set()
    for fence in fences:
        if fence["lang"] == "usage":
            found = usage_report(usage_fence_synopses(fence["body"]), False)
            if found:
                report(fence["line"], found[1], found[0])
            continue
        for code, message, severity in code_meta_reports(fence["meta"]):
            if message in seen_meta:
                continue
            seen_meta.add(message)
            report(fence["line"], message, code, severity)

    if h1_count != 1 and not fragment:
        report(None, f"expected exactly one H1, found {h1_count}")

    def report_inline(line_no: int, message: str, code: str, severity: str) -> None:
        findings.append(Finding(path, line_no + offset, message, code, severity))

    check_inline_directives(lines, spec, report_inline)

    return findings


def main(argv: list[str]) -> int:
    spec_path: Path | None = None
    args = list(argv)
    if "--spec" in args:
        position = args.index("--spec")
        if position + 1 >= len(args):
            print("--spec requires a path", file=sys.stderr)
            return 2
        spec_path = Path(args[position + 1])
        del args[position : position + 2]
    as_json = "--json" in args
    fragment = "--fragment" in args
    args = [arg for arg in args if arg not in {"--json", "--fragment"}]

    paths = [Path(arg) for arg in args]
    if not paths:
        print(
            "Usage: check_payload_markdown_doc.py [--spec directive-spec.json] [--json] [--fragment] <markdown-file> [...]\n"
            "  --json      print findings as JSON (path, line, code, message)\n"
            "  --fragment  the files are fragments: skip the one-H1 check",
            file=sys.stderr,
        )
        return 2

    spec = load_spec(spec_path)
    findings: list[Finding] = []
    for path in paths:
        if path.is_file() and path.suffix == ".md":
            findings.extend(check_file(path, spec, fragment))

    if as_json:
        print(json.dumps([finding.to_json() for finding in findings], ensure_ascii=False))
    else:
        for finding in findings:
            print(finding)

    return 1 if any(finding.severity != "info" for finding in findings) else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
