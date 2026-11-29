/**
 * Inputs for code fence meta, `::usage` and `:::exchange` diagnostics, shared
 * by the editor/renderer parity test (dev/parity.int.spec.ts) and the Python
 * checker test (dev/spec.int.spec.ts).
 */
export const CODE_COMPANION_CODES = [
  'exchange-needs-pair',
  'invalid-code-meta',
  'unknown-code-meta',
  'usage-empty',
  'usage-unbalanced',
] as const

export const CODE_COMPANION_VECTORS: Record<string, string> = {
  codeMetaInvalidRanges: '```ts {a-b} ins={3-1}\nx\n```\n\n```ts del=2\ny\n```',
  codeMetaUnknownTokens: '```ts copy filename="a.ts"\nx\n```\n\n```ts copy\ny\n```',
  exchangeNeedsPair: ':::exchange[One]\n\n```json\n{}\n```\n\n:::',
  exchangeUnclosed: ':::exchange\n\n```text\na\n```',
  usageEmpty: '::usage[]\n\n::usage',
  usageFenceEmpty: '```usage\n\n```',
  usageFenceUnbalanced: '```usage\norbit [--x\n```',
  usageUnbalanced: '::usage[orbit <name [--yes]]\n\n::usage[orbit]{bogus}',
}
