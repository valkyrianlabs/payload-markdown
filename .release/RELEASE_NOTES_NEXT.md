# Directive registry groundwork and a callout theme hint

This release reorganises how directives are defined inside the package, in preparation for new reference-documentation directives. Rendered HTML, headings, links and text are unchanged for existing content, checked byte for byte against 1.8.1 on this repository's docs and two other docs sets. `directive-spec.json` and the public exports are unchanged too. The only difference in diagnostics is the callout hint below. There is nothing to migrate.

#### Callout theme hint

A callout written with a variant name as its theme, such as `:::callout{theme="warning"}`, is a common mix-up: `theme` picks the surface (`soft`, `solid`, `glass`) and `variant` the colour. The renderer, `markdownValidate` and the editor now say so:

```text
Unknown theme "warning" on "callout". Falling back to "soft". "warning" is a callout variant; use variant="warning".
```

Rendering is unchanged: the callout still falls back to the default theme and the `note` variant, so fix the markdown to get the intended colour. A custom callout theme that is really named like a variant is not reported.
