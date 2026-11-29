/**
 * Synced tab sets (`:::tabs{sync="os"}`): every tabs block on the page whose
 * `data-tabs-sync` key matches switches to the value the reader picked, and
 * the choice is remembered in `localStorage` for later visits. Blocks of
 * other renderer instances on the same page switch too, so the lookup runs
 * on the whole document rather than one renderer's root.
 *
 * Without scripting each block shows its authored default; nothing here is
 * needed to read the content.
 */

const SYNCED_TABS_SELECTOR = '[data-directive="tabs"][data-tabs-sync]'
const STORAGE_PREFIX = 'payload-markdown:tabs-sync:'

export type SetActiveTab = (tabs: HTMLElement, value: string) => void

function getStorageKey(key: string): string {
  return `${STORAGE_PREFIX}${key}`
}

/** Storage can be missing or throw (private windows, blocked site data); the choice is then not kept. */
function readChoice(key: string): null | string {
  try {
    return window.localStorage.getItem(getStorageKey(key))
  } catch {
    return null
  }
}

function writeChoice(key: string, value: string) {
  try {
    window.localStorage.setItem(getStorageKey(key), value)
  } catch {
    // Not kept for the next visit; the page still switches.
  }
}

/** The enabled trigger of `tabs` itself (not of tabs nested in its panels) for `value`. */
function findOwnEnabledTrigger(tabs: HTMLElement, value: string): HTMLElement | undefined {
  return Array.from(tabs.querySelectorAll<HTMLElement>('[data-tab-trigger]')).find(
    (trigger) =>
      trigger.closest('[data-directive="tabs"]') === tabs &&
      trigger.getAttribute('data-tab-value') === value &&
      !trigger.hasAttribute('disabled'),
  )
}

function isActive(trigger: HTMLElement): boolean {
  return trigger.getAttribute('aria-selected') === 'true'
}

/** Switches every other set with `key` that has an enabled tab `value`; returns whether any changed. */
function switchSets(key: string, value: string, except: HTMLElement | undefined, setActiveTab: SetActiveTab): boolean {
  let changed = false

  for (const tabs of document.querySelectorAll<HTMLElement>(SYNCED_TABS_SELECTOR)) {
    if (tabs === except || tabs.getAttribute('data-tabs-sync') !== key) continue

    const trigger = findOwnEnabledTrigger(tabs, value)
    if (!trigger || isActive(trigger)) continue

    setActiveTab(tabs, value)
    changed = true
  }

  return changed
}

/**
 * After the reader activated `value` in `tabs`: switches the other sets with
 * the same key and stores the choice. Sets above the trigger may change
 * height, so the page is scrolled by the difference to keep the trigger where
 * the reader saw it.
 */
export function syncTabs(tabs: HTMLElement, value: string, trigger: HTMLElement, setActiveTab: SetActiveTab) {
  const key = tabs.getAttribute('data-tabs-sync')
  if (!key) return

  writeChoice(key, value)

  const before = trigger.getBoundingClientRect().top

  if (!switchSets(key, value, tabs, setActiveTab)) return

  // Instant, so a host's `scroll-behavior: smooth` does not animate the correction.
  const shift = trigger.getBoundingClientRect().top - before
  if (shift !== 0) window.scrollBy({ behavior: 'instant', top: shift })
}

/** On mount: applies stored choices to the synced sets of `root` that have that value. */
export function restoreSyncedTabs(root: HTMLElement, setActiveTab: SetActiveTab) {
  const choices = new Map<string, null | string>()

  for (const tabs of root.querySelectorAll<HTMLElement>(SYNCED_TABS_SELECTOR)) {
    const key = tabs.getAttribute('data-tabs-sync')
    if (!key) continue

    if (!choices.has(key)) choices.set(key, readChoice(key))

    const value = choices.get(key)
    const trigger = value ? findOwnEnabledTrigger(tabs, value) : undefined

    if (value && trigger && !isActive(trigger)) setActiveTab(tabs, value)
  }
}
