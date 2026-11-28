/**
 * Progressive enhancement of reference tables (`docs-table`) and entries,
 * driven by event delegation from `MarkdownRendererClient`. Everything works
 * on the server-rendered DOM hooks (Appendix A of the reference-docs
 * proposal), so state lives in the DOM itself: it survives a tabs switch and
 * needs no React state.
 *
 * - Disclosure buttons (`[data-docs-toggle]`) flip `aria-expanded`; row and
 *   detail visibility is then derived from the buttons, so the two never
 *   disagree.
 * - Expand all / collapse all (`[data-docs-expand]`), and a filter box
 *   (`[data-docs-filter]`) that matches names and summaries, keeps the
 *   ancestors of matches visible, restores the prior expansion when cleared,
 *   and announces the count in the toolbar's status.
 * - The row named in the URL fragment is revealed (ancestors expanded, its
 *   detail opened, its tab and `<details>` opened), scrolled to and focused,
 *   on load and on `hashchange`.
 * - Each row permalink gets a copy-link button.
 */

const TABLE_SELECTOR = '[data-directive="docs-table"]'
const ENTRY_SELECTOR = '[data-directive="entry"]'

type Item = {
  /** List layout: the element holding the child blocks. */
  childrenContainer?: HTMLElement
  childrenToggle?: HTMLButtonElement
  detail?: HTMLElement
  detailToggle?: HTMLButtonElement
  element: HTMLElement
  parent?: Item
  text: string
}

type TableState = {
  /** `aria-expanded` of every toggle before filtering began. */
  snapshot?: Map<HTMLButtonElement, string>
}

const states = new WeakMap<HTMLElement, TableState>()

function getState(table: HTMLElement): TableState {
  let state = states.get(table)

  if (!state) {
    state = {}
    states.set(table, state)
  }

  return state
}

/** Elements of this table only, not of tables nested in its entry bodies. */
function own<T extends Element>(table: HTMLElement, selector: string): T[] {
  return Array.from(table.querySelectorAll<T>(selector)).filter((element) => element.closest(TABLE_SELECTOR) === table)
}

function isExpanded(button: HTMLButtonElement | undefined): boolean {
  return !button || button.getAttribute('aria-expanded') === 'true'
}

function setExpanded(button: HTMLButtonElement | undefined, expanded: boolean) {
  button?.setAttribute('aria-expanded', expanded ? 'true' : 'false')
}

function controlled(button: HTMLButtonElement | undefined): HTMLElement | undefined {
  const id = button?.getAttribute('aria-controls')?.split(/\s+/)[0]

  return id ? (document.getElementById(id) ?? undefined) : undefined
}

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase()
}

function readItems(table: HTMLElement): Item[] {
  const layout = table.getAttribute('data-layout')

  if (layout === 'list') {
    const elements = own<HTMLElement>(table, '.vl-md-entry[data-entry]')
    const byElement = new Map<HTMLElement, Item>()

    return elements.map((element) => {
      const head = element.querySelector<HTMLElement>(':scope > .vl-md-entry-head')
      const childrenToggle = head?.querySelector<HTMLButtonElement>('[data-docs-toggle="children"]') ?? undefined
      const summary = element.querySelector(':scope > .vl-md-entry-summary')?.textContent ?? ''
      const parentElement = element.parentElement?.closest<HTMLElement>('.vl-md-entry[data-entry]')
      const item: Item = {
        ...(childrenToggle ? { childrenContainer: controlled(childrenToggle), childrenToggle } : {}),
        element,
        ...(parentElement && byElement.has(parentElement) ? { parent: byElement.get(parentElement) } : {}),
        text: normalize(`${element.getAttribute('data-entry') ?? ''} ${summary}`),
      }

      byElement.set(element, item)

      return item
    })
  }

  const rows = own<HTMLElement>(table, 'tr[data-entry]')
  const byId = new Map<string, Item>()

  return rows.map((element) => {
    const childrenToggle = element.querySelector<HTMLButtonElement>('[data-docs-toggle="children"]') ?? undefined
    const detailToggle = element.querySelector<HTMLButtonElement>('[data-docs-toggle="detail"]') ?? undefined
    const summary = element.querySelector('td[data-field="summary"]')?.textContent ?? ''
    const parent = byId.get(element.getAttribute('data-parent') ?? '')
    const item: Item = {
      ...(childrenToggle ? { childrenToggle } : {}),
      ...(detailToggle ? { detail: controlled(detailToggle), detailToggle } : {}),
      element,
      ...(parent ? { parent } : {}),
      text: normalize(`${element.getAttribute('data-entry') ?? ''} ${summary}`),
    }

    byId.set(element.id, item)

    return item
  })
}

function getQuery(table: HTMLElement): string {
  const input = own<HTMLInputElement>(table, '[data-docs-filter]')[0]

  return normalize(input?.value ?? '')
}

/** Shows and hides rows from the toggles and the filter. */
function apply(table: HTMLElement, items = readItems(table)) {
  const query = getQuery(table)
  const matched = new Set<Item>()
  const kept = new Set<Item>()

  if (query)
    for (const item of items) {
      if (!item.text.includes(query)) continue

      matched.add(item)
      for (let current: Item | undefined = item; current; current = current.parent) kept.add(current)
    }

  // Under a filter, a row shows when it or a descendant matches, or when an
  // ancestor matched (a matched row keeps its subtree, as toggled).
  const passes = (item: Item): boolean => {
    if (!query || kept.has(item)) return true

    for (let current = item.parent; current; current = current.parent) if (matched.has(current)) return true

    return false
  }

  const visible = new Map<Item, boolean>()

  for (const item of items) {
    if (item.childrenContainer) {
      // List layout: nesting hides descendants; only the filter hides blocks.
      item.childrenContainer.hidden = !isExpanded(item.childrenToggle)
      item.element.hidden = !passes(item)
      continue
    }

    const parentShown = !item.parent || (visible.get(item.parent) === true && isExpanded(item.parent.childrenToggle))
    const shown = parentShown && passes(item)

    visible.set(item, shown)
    if (item.element.tagName === 'TR') item.element.hidden = !shown
    else if (!item.childrenToggle) item.element.hidden = !passes(item)

    if (item.detail) item.detail.hidden = !(shown && isExpanded(item.detailToggle))
  }

  const status = own<HTMLElement>(table, '[data-docs-status]')[0]

  if (status)
    status.textContent = query
      ? matched.size === 0
        ? 'No entries match'
        : `${matched.size} of ${items.length} ${items.length === 1 ? 'entry' : 'entries'}`
      : ''
}

function toggles(table: HTMLElement): HTMLButtonElement[] {
  return own<HTMLButtonElement>(table, '[data-docs-toggle]')
}

function setAll(table: HTMLElement, expanded: boolean) {
  const state = getState(table)

  for (const button of toggles(table)) {
    // Collapse all keeps the top level in view: it closes children and details.
    setExpanded(button, expanded)
    state.snapshot?.set(button, expanded ? 'true' : 'false')
  }

  apply(table)
}

function onFilterInput(table: HTMLElement, input: HTMLInputElement) {
  const state = getState(table)
  const query = normalize(input.value)

  if (query && !state.snapshot)
    state.snapshot = new Map(toggles(table).map((button) => [button, button.getAttribute('aria-expanded') ?? 'false']))

  if (!query) {
    if (state.snapshot) for (const [button, value] of state.snapshot) button.setAttribute('aria-expanded', value)
    state.snapshot = undefined
    apply(table)
    return
  }

  // Open the ancestors of every match (from the snapshot, so narrowing the
  // query closes what a wider query had to open).
  const items = readItems(table)

  if (state.snapshot) for (const [button, value] of state.snapshot) button.setAttribute('aria-expanded', value)

  for (const item of items) {
    if (!item.text.includes(query)) continue
    for (let current = item.parent; current; current = current.parent) setExpanded(current.childrenToggle, true)
  }

  apply(table, items)
}

function clearFilter(table: HTMLElement) {
  const input = own<HTMLInputElement>(table, '[data-docs-filter]')[0]
  if (!input || !input.value) return

  input.value = ''
  onFilterInput(table, input)
}

/** Opens tabs panels and `<details>` around `element`, innermost last. */
function revealContainers(element: HTMLElement) {
  for (let current = element.parentElement; current; current = current.parentElement) {
    if (current.tagName === 'DETAILS') (current as HTMLDetailsElement).open = true

    if (current.hasAttribute('data-tab-panel') && current.hidden) {
      const tabs = current.closest<HTMLElement>('[data-directive="tabs"]')
      const value = current.getAttribute('data-tab-value')
      const trigger = Array.from(tabs?.querySelectorAll<HTMLElement>('[data-tab-trigger]') ?? []).find(
        (candidate) =>
          candidate.closest('[data-directive="tabs"]') === tabs && candidate.getAttribute('data-tab-value') === value,
      )

      // The tabs handler owns tab state; a click keeps it consistent.
      trigger?.click()
    }
  }
}

/** The row, block or entry an id names (a detail or children id names its owner). */
function findTarget(root: HTMLElement, id: string): HTMLElement | undefined {
  const element = document.getElementById(id)
  if (!element || !root.contains(element)) return undefined

  const owner = element.getAttribute('data-entry-detail')
  if (owner) return document.getElementById(owner) ?? undefined

  if (element.matches('.vl-md-entry-children')) return element.closest<HTMLElement>('.vl-md-entry[data-entry]') ?? undefined
  if (element.matches('tr[data-entry], .vl-md-entry[data-entry], [data-directive="entry"]')) return element

  return undefined
}

export function revealDocsEntry(root: HTMLElement, id: string, options: { focus?: boolean } = {}): boolean {
  const target = findTarget(root, id)
  if (!target) return false

  const table = target.closest<HTMLElement>(TABLE_SELECTOR)

  if (table) {
    const items = readItems(table)
    const item = items.find((candidate) => candidate.element === target)

    if (item) {
      if (getQuery(table) && !item.text.includes(getQuery(table))) clearFilter(table)

      for (let current = item.parent; current; current = current.parent) setExpanded(current.childrenToggle, true)
      if (item.detailToggle) setExpanded(item.detailToggle, true)

      apply(table)
    }
  }

  revealContainers(target)

  if (options.focus !== false) {
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
    target.scrollIntoView({ block: 'start' })
    target.focus({ preventScroll: true })
  }

  return true
}

function currentHashId(): string | undefined {
  const hash = window.location.hash.slice(1)
  if (!hash) return undefined

  try {
    return decodeURIComponent(hash)
  } catch {
    return hash
  }
}

const LINK_ICON =
  '<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 9.5a3 3 0 0 0 4.24 0l2.5-2.5a3 3 0 0 0-4.24-4.24l-.75.75"/><path d="M9.5 6.5a3 3 0 0 0-4.24 0l-2.5 2.5a3 3 0 0 0 4.24 4.24l.75-.75"/></svg>'

function addCopyLinkButtons(root: HTMLElement) {
  const anchors = root.querySelectorAll<HTMLAnchorElement>(
    `:is(${TABLE_SELECTOR}, ${ENTRY_SELECTOR}) a.vl-md-docs-anchor[href^="#"]`,
  )

  anchors.forEach((anchor) => {
    if (anchor.nextElementSibling?.hasAttribute('data-docs-copy-link')) return

    const name = anchor.textContent?.trim() ?? ''
    const button = document.createElement('button')

    button.type = 'button'
    button.className = 'vl-md-docs-copy'
    button.setAttribute('data-docs-copy-link', anchor.getAttribute('href')!.slice(1))
    button.setAttribute('aria-label', `Copy link to ${name}`)
    button.title = 'Copy link'
    button.innerHTML = LINK_ICON
    anchor.after(button)
  })
}

/**
 * Wires reference tables in `root`. Returns the cleanup. `timeouts` is the
 * client component's timer set (copy feedback is reset after 2 s).
 */
export function setupDocsTables(root: HTMLElement, timeouts: Set<number>): () => void {
  const tables = Array.from(root.querySelectorAll<HTMLElement>(TABLE_SELECTOR))
  const entries = root.querySelectorAll(ENTRY_SELECTOR)

  if (tables.length === 0 && entries.length === 0) return () => {}

  for (const toolbar of root.querySelectorAll<HTMLElement>('[data-docs-toolbar]')) toolbar.hidden = false
  addCopyLinkButtons(root)

  const onClick = (event: Event) => {
    const target = event.target as HTMLElement | null
    const button = target?.closest<HTMLButtonElement>('button')
    if (!button || !root.contains(button)) return

    const table = button.closest<HTMLElement>(TABLE_SELECTOR)

    if (button.hasAttribute('data-docs-toggle') && table) {
      setExpanded(button, !isExpanded(button))
      getState(table).snapshot?.set(button, button.getAttribute('aria-expanded')!)
      apply(table)
      return
    }

    const expand = button.getAttribute('data-docs-expand')

    if (expand && table) {
      setAll(table, expand === 'all')
      return
    }

    const id = button.getAttribute('data-docs-copy-link')

    if (id) {
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}#${encodeURIComponent(id)}`
      const done = (ok: boolean) => {
        button.setAttribute('data-copied', ok ? 'true' : 'false')
        button.setAttribute('aria-label', ok ? 'Link copied' : 'Copy failed')

        const timeout = window.setTimeout(() => {
          button.removeAttribute('data-copied')
          button.setAttribute('aria-label', `Copy link to ${button.previousElementSibling?.textContent?.trim() ?? ''}`)
          timeouts.delete(timeout)
        }, 2000)

        timeouts.add(timeout)
      }

      if (navigator.clipboard)
        void navigator.clipboard.writeText(url).then(
          () => done(true),
          () => done(false),
        )
      else done(false)
    }
  }

  const onInput = (event: Event) => {
    const input = event.target as HTMLInputElement | null
    if (!input?.matches?.('[data-docs-filter]') || !root.contains(input)) return

    const table = input.closest<HTMLElement>(TABLE_SELECTOR)
    if (table) onFilterInput(table, input)
  }

  const onKeydown = (event: KeyboardEvent) => {
    const input = event.target as HTMLInputElement | null
    if (event.key !== 'Escape' || !input?.matches?.('[data-docs-filter]') || !input.value) return

    const table = input.closest<HTMLElement>(TABLE_SELECTOR)
    if (!table) return

    event.preventDefault()
    clearFilter(table)
  }

  const onHashChange = () => {
    const id = currentHashId()
    if (id) revealDocsEntry(root, id)
  }

  root.addEventListener('click', onClick)
  root.addEventListener('input', onInput)
  root.addEventListener('keydown', onKeydown)
  window.addEventListener('hashchange', onHashChange)

  // A filter value the browser restored (back/forward cache, autofill).
  for (const table of tables) if (getQuery(table)) onFilterInput(table, own<HTMLInputElement>(table, '[data-docs-filter]')[0])

  onHashChange()

  return () => {
    root.removeEventListener('click', onClick)
    root.removeEventListener('input', onInput)
    root.removeEventListener('keydown', onKeydown)
    window.removeEventListener('hashchange', onHashChange)
  }
}
