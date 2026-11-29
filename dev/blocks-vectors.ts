/**
 * Parity vectors for `tabs sync`, `:::related` and `:::index`: the renderer,
 * the editor linter (dev/parity.int.spec.ts) and the skills' Python checker
 * (dev/blocks-checker.int.spec.ts) must agree on their codes and lines.
 */
export const BLOCKS_PARITY_VECTORS: Record<string, string> = {
  indexBadSort: ':::index{sort="random" #Index}\n:::',
  indexClean: '## Commands\n\n:::index{kind="command"}\n:::\n\n:::entry[orbit sync]{kind="command"}\nSync now.\n:::',
  indexWithContent: '# A\n\n:::index{kind="option"}\nAuthored note.\n\n```text\nx\n```\n:::\n\n:::entry[--force]{kind="option"}\nForce.\n:::',
  indexWithFenceOnly: ':::index{kind="option"}\n```text\nx\n```\n:::\n\n:::entry[--force]{kind="option"}\nForce.\n:::',
  relatedBadId: ':::related{#7}\n- [Remotes](/guide/remotes)\n:::',
  relatedClean: ':::related[See also]\n- [Remotes](/guide/remotes) How replicas find each other.\n- <https://example.com/orbit>\n:::',
  relatedItemNoLink: 'Intro.\n\n:::related\n- [Remotes](/guide/remotes)\n- Remotes are described elsewhere.\n- [Sync](/guide/sync) Settings.\n:::',
  relatedNoLinks: ':::related\nSee the guide.\n\n- Remotes\n- Sync\n:::',
  relatedNoList: 'Intro.\n\n:::related\n:::',
  relatedUnclosed: ':::related\nNothing here.',
  tabsSyncBare: ':::tabs{sync}\n:::tab[A]\na\n:::\n:::',
  tabsSyncEmpty: 'Intro.\n\n:::tabs{sync=""}\n:::tab[A]\na\n:::\n:::',
  tabsSyncKey: ':::tabs{sync="os"}\n:::tab[Linux]{value="linux"}\na\n:::\n:::',
}

/** Codes the three agree on, line for line, in every vector above. */
export const BLOCKS_PARITY_CODES = [
  'invalid-tabs-sync',
  'related-no-links',
  'related-item-no-link',
  'index-has-content',
  'invalid-id',
] as const

/** Codes the Python checker leaves to the renderer (they need an inline parse or the page's entries). */
export const BLOCKS_RENDERER_ONLY_CODES = ['related-item-no-link', 'index-empty'] as const
