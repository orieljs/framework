import { Live } from '@orieljs/live-client'
import { applyAppearance, getAppearance, initializeAppearance, onAppearanceChange, setAppearance, type Appearance } from './appearance'
import { setTestsRun, testsRun } from './checklist'
import { initializeMenus } from './menus'
import { firstName, initials } from './names'

initializeAppearance()
initializeMenus()

/** The user menu shows a new name and email as soon as the profile is saved (Settings/Profile dispatches profile-updated). */
Live.on('profile-updated', ({ name, email }) => {
  if (typeof name === 'string') {
    for (const element of document.querySelectorAll('[data-user="name"]')) element.textContent = name
    for (const element of document.querySelectorAll('[data-user="first-name"]')) element.textContent = firstName(name)
    for (const element of document.querySelectorAll('[data-user="initials"]')) element.textContent = initials(name)
  }
  if (typeof email === 'string') {
    for (const element of document.querySelectorAll('[data-user="email"]')) element.textContent = email
  }
})

/**
 * Leaving a page drops what it showed once (the two-factor page's QR code, setup key and recovery codes, marked
 * `data-secret`), so the browser's back/forward cache can't show them again after a log out.
 */
window.addEventListener('pagehide', () => {
  for (const element of document.querySelectorAll('[data-secret]')) element.remove()
})

/** Every Light / Dark / System switch and preview on the page shows the current choice. */
function showAppearance(appearance: Appearance): void {
  for (const element of document.querySelectorAll<HTMLElement>('[data-appearance]')) {
    const current = element.dataset.appearance === appearance
    if (element.hasAttribute('aria-pressed')) element.setAttribute('aria-pressed', String(current))
    else element.toggleAttribute('data-current', current)
  }
}

/** The dashboard's manual tick ("Run the tests", kept in the browser) and the count it adds to. */
function showChecklist(): void {
  const box = document.querySelector<HTMLInputElement>('#step-tests')
  if (box === null) return
  box.checked = testsRun()
  box.closest('.step')?.toggleAttribute('data-done', box.checked)
  const steps = document.querySelectorAll('.step')
  const done = document.querySelectorAll('.step[data-done]').length
  const progress = document.querySelector<HTMLProgressElement>('.progress')
  if (progress !== null) progress.value = done
  const line = document.querySelector('[data-steps]')
  if (line !== null) line.textContent = `${done} of ${steps.length} steps done. Each one ticks itself off.`
}

/**
 * A command's Copy button: copies it, then says "Copied" for two seconds, on the button and in the polite live region
 * after it (screen readers announce that one). Where the browser offers no clipboard (plain http) or refuses the
 * write, it stays on "Copy".
 */
async function copy(button: HTMLElement): Promise<void> {
  const copied = await navigator.clipboard?.writeText(button.dataset.copy ?? '').then(
    () => true,
    () => false,
  )
  if (copied !== true) return
  // A command's button says it in its label; a plain Copy button (the two-factor setup key's) on itself.
  const label = button.querySelector('.copy-label') ?? button
  const region = button.nextElementSibling?.matches('[aria-live]') ? button.nextElementSibling : null
  if (label !== null) label.textContent = 'Copied'
  if (region !== null) region.textContent = 'Copied'
  setTimeout(() => {
    if (label !== null) label.textContent = 'Copy'
    if (region !== null) region.textContent = ''
  }, 2000)
}

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null
  const choice = target?.closest<HTMLElement>('[data-appearance]')
  if (choice) setAppearance(choice.dataset.appearance as Appearance)
  const command = target?.closest<HTMLElement>('[data-copy]')
  if (command) void copy(command)
})

document.addEventListener('change', (event) => {
  if (!(event.target instanceof HTMLInputElement) || event.target.id !== 'step-tests') return
  setTestsRun(event.target.checked)
  showChecklist()
})

onAppearanceChange(showAppearance)
// o:navigate swaps the page: show the browser's state on the new one (another tab may have changed the theme).
window.addEventListener('live:navigated', () => {
  applyAppearance(getAppearance())
  showAppearance(getAppearance())
  showChecklist()
})
showAppearance(getAppearance())
showChecklist()

Live.start()
