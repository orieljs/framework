/**
 * The menus are native <details data-menu> disclosures (the user menu, the phone's navigation): they open and close
 * without any script. This adds what a menu is expected to do: Escape closes it (and returns focus to its button), a
 * click elsewhere closes it, and so do a choice inside it and focus moving out of it. Listeners sit on the document,
 * so menus that a page visit renders later are covered too.
 */
let started = false

const openMenus = (): HTMLDetailsElement[] => [
  ...document.querySelectorAll<HTMLDetailsElement>('details[data-menu][open]'),
]

/** Once per page, from the kit's browser entry. */
export function initializeMenus(): void {
  if (started) return
  started = true

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    for (const menu of openMenus()) {
      const hadFocus = menu.contains(document.activeElement)
      menu.open = false
      if (hadFocus) menu.querySelector<HTMLElement>(':scope > summary')?.focus()
    }
  })

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null
    for (const menu of openMenus()) {
      const summary = menu.querySelector(':scope > summary')
      if (target !== null && summary?.contains(target)) continue
      if (target === null || !menu.contains(target) || target.closest('a, button') !== null) menu.open = false
    }
  })

  // Only when focus moves to another element: a click on the menu's own text, or leaving the window, keeps it open.
  document.addEventListener('focusout', (event) => {
    const next = event.relatedTarget
    if (!(next instanceof Node) || !(event.target instanceof Node)) return
    for (const menu of openMenus()) if (menu.contains(event.target) && !menu.contains(next)) menu.open = false
  })
}
