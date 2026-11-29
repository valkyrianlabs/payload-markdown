import type { Element, ElementContent, Root } from 'hast'
import type { Plugin } from 'unified'

import { visit } from 'unist-util-visit'

import type { ResolvedDirectiveTheme } from '../../directives/themes.js'
import type { DirectiveFinalizeHelpers } from '../../directives/types.js'
import type { MarkdownRenderConfig } from '../../types/core.js'

import { applyInlineRoles, resolveInlineRefs } from '../../directives/inline/hast.js'
import { layoutDirectiveRegistry } from '../../directives/registry.js'
import { type DiagnosticFile, reportDiagnostic } from '../diagnostics.js'
import { getDirectiveRenderStore, getRenderData, getRenderEntries, recordRenderEntries } from '../renderData.js'

function compactClassNames(...values: Array<string | undefined>): string[] {
  return values.flatMap((value) => value?.split(/\s+/).filter(Boolean) ?? [])
}

function mergeClassNames(...values: Array<string | undefined>): string[] {
  const tokens = compactClassNames(...values)
  const seen = new Set<string>()
  const out: string[] = []

  for (let i = tokens.length - 1; i >= 0; --i) {
    const token = tokens[i]
    if (seen.has(token)) continue
    seen.add(token)
    out.push(token)
  }

  return out.reverse()
}

function isElement(node: unknown): node is Element {
  return Boolean(
    node && typeof node === 'object' && 'type' in node && (node as Element).type === 'element',
  )
}

function isCellBoundary(node: ElementContent): boolean {
  return isElement(node) && ['h2', 'h3', 'h4'].includes(node.tagName)
}

function wrapAsCell(
  children: ElementContent[],
  columnClassName?: string,
  cellTheme?: ResolvedDirectiveTheme,
): Element {
  return {
    type: 'element',
    children,
    properties: {
      className: mergeClassNames(
        cellTheme?.hookClassName ??
          'flex flex-col w-full gap-2 [&>h2]:text-2xl [&>h2]:my-4 [&>h3]:text-xl [&>h3]:my-3 [&>h4]:text-lg [&>h4]:my-2',
        cellTheme?.modifierClassName,
        cellTheme?.classes,
        columnClassName,
      ),
      dataTheme: cellTheme?.name,
      dataVlLayout: 'cell',
    },
    tagName: 'div',
  }
}

function groupChildrenIntoCells(
  children: ElementContent[],
  columnClassName?: string,
  cellTheme?: ResolvedDirectiveTheme,
): ElementContent[] {
  const groups: ElementContent[][] = []
  let current: ElementContent[] = []

  for (const child of children) {
    if (isCellBoundary(child) && current.length > 0) {
      groups.push(current)
      current = [child]
      continue
    }

    current.push(child)
  }

  if (current.length > 0) groups.push(current)

  return groups.map((group) => wrapAsCell(group, columnClassName, cellTheme))
}

/** Id reservation for one render (exported for tests: `used` lets them count lookups). */
export function createIdRegistry(tree: Root, used: Set<string> = new Set<string>()) {

  visit(tree, 'element', (node) => {
    const id = node.properties?.id
    if (typeof id === 'string' && id) used.add(id)
  })

  // Where the suffix search of each base list resumes. Ids are never released,
  // so every suffix below a list's last result is still taken: resuming there
  // gives the same ids as searching from 0, without the quadratic retries.
  const nextSuffix = new Map<string, number>()

  return (bases: string[]): string[] => {
    const key = bases.join('\u0000')

    for (let suffix = nextSuffix.get(key) ?? 0; ; ++suffix) {
      const ids = bases.map((base) => (suffix === 0 ? base : `${base}-${suffix}`))

      if (ids.every((id) => !used.has(id))) {
        for (const id of ids) used.add(id)
        nextSuffix.set(key, suffix + 1)
        return ids
      }
    }
  }
}

export const rehypeApplyLayoutClasses: Plugin<[MarkdownRenderConfig?], Root> = (
  config: MarkdownRenderConfig = {},
) => {
  return async (tree: Root, file) => {
    const reserveIds = createIdRegistry(tree)
    const store = getDirectiveRenderStore(file)

    visit(tree, 'element', (node) => {
      if (!isElement(node)) return

      const marker = node.properties?.dataVlLayout
      if (typeof marker !== 'string') return

      const definition = layoutDirectiveRegistry.get(marker)
      if (!definition?.applyHast) return

      definition.applyHast(node, config, {
        groupChildrenIntoCells,
        mergeClassNames,
        recordEntries: (entries, order) => recordRenderEntries(file, entries, order),
        reserveIds,
        store,
      })
    })

    // Inline roles: key caps and version badges, and `:since` / `:deprecated`
    // copied into the entry they sit in, before any finalizer reads `entries`.
    applyInlineRoles(tree, store, getRenderEntries(file))

    // Second pass (`finalizeHast`): every directive has been applied, so the
    // page's entries and ids are final. Elements are collected first, since a
    // finalizer may replace its own children; they run in document order.
    const pending: Array<{ definition: NonNullable<ReturnType<typeof layoutDirectiveRegistry.get>>; node: Element }> = []

    visit(tree, 'element', (node) => {
      const marker = node.properties?.dataVlLayout
      if (typeof marker !== 'string') return

      const definition = layoutDirectiveRegistry.get(marker)
      if (definition?.finalizeHast) pending.push({ definition, node })
    })

    const report = ({ code, message, place, severity }: Parameters<DirectiveFinalizeHelpers['report']>[0]) =>
      reportDiagnostic(file as DiagnosticFile, message, {
        ...(code ? { code } : {}),
        ...(place ? { place } : {}),
        ...(severity ? { severity } : {}),
        source: 'directive',
      })

    if (pending.length > 0) {
      const helpers = {
        entries: getRenderEntries(file),
        headings: getRenderData(file).headings ?? [],
        mergeClassNames,
        report,
        reserveIds,
        store,
      } satisfies DirectiveFinalizeHelpers

      for (const { definition, node } of pending) await definition.finalizeHast?.(node, config, helpers)
    }

    // References last: whatever the finalizers produced is in place.
    await resolveInlineRefs(tree, store, {
      config,
      entries: getRenderEntries(file),
      headingIds: (getRenderData(file).headings ?? []).map((heading) => heading.id),
      report,
    })
  }
}
