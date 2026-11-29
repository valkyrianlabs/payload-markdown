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
# Builds with Tailwind 3 no longer fail on the renderer stylesheet

1.9.1 and 1.9.2 broke the build of any app that runs the renderer stylesheet through Tailwind 3's
PostCSS plugin:

```
CssSyntaxError: .../payload-markdown/dist/components/MarkdownRenderer/index.css:
`@layer base` is used but no matching `@tailwind base` directive is present.
```

The reference-table styles put their no-script and print rules in the `base` cascade layer, so they
out-rank Tailwind 4's preflight rule for `[hidden]`. Tailwind 3 reads a literal `@layer base` as its
own directive. The stylesheet now writes the layer name with a CSS escape, which Tailwind 3 leaves
alone and browsers read as the same `base` layer. Rendering is unchanged on Tailwind 4, Tailwind 3
and without Tailwind.

If you pinned 1.8.1 to work around this, 1.9.3 is safe to take.
