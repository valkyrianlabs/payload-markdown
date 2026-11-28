## Dependencies

- Raw HTML in Markdown is now parsed with parse5 8.1 (through `rehype-raw` / `hast-util-raw` 9.2),
  which fixes a series of crash, denial-of-service and mutation-XSS issues in the HTML parser.
  Content that used to fail with "Failed to render markdown." because of such input, for example a
  pair of lone low surrogates inside a raw HTML block or an `<svg><select><template>` shape, now
  renders (still sanitized), and pathologically nested raw HTML fails in a fraction of the time.
- GFM tables keep the line breaks between their rows and cells inside the `<table>` instead of
  collecting them as a run of blank lines in front of it. The table renders exactly as before
  (whitespace between table elements is not displayed); only the HTML string differs, so exact
  snapshots of rendered tables need updating.
