import type { Page } from '@playwright/test'
import { BUTTONS, HEADINGS, LABELS, LINKS, MAIL_SUBJECTS, MENUS, MESSAGES, NAVS, PASSWORD, tabTitle, TITLES, URLS, USER } from '../contract'
import { expect, test, type Kit } from '../support/fixtures'
import { gotoAndCheckHydration } from '../support/hydration'
import { mailLink, uniqueEmail } from '../support/mail'

// The auth flow every browser kit passes unchanged (Laravel's v1.0.1 starter kits): role and label locators, the
// contract's strings, a fresh user per test.

const NEW_PASSWORD = 'password-5678'

/** Opens a page and waits for the network to settle: typing before hydration could submit a plain HTML form. */
async function open(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'networkidle' })
}

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })
const nav = (page: Page, name: string) => page.getByRole('navigation', { name })

/** Tags the page's one status region, so expectAnnounced() can tell that it was in place before its message came. */
async function markStatusRegion(page: Page): Promise<void> {
  await expect(page.getByRole('status'), 'the page keeps one status region, empty until a message comes').toHaveCount(1)
  const empty = await page.getByRole('status').evaluate((element) => {
    ;(element as unknown as { __orielStatus: boolean }).__orielStatus = true
    return element.matches(':empty')
  })
  expect(empty, 'the status region is empty until a message comes').toBe(true)
}

/**
 * The message shows in the region markStatusRegion() tagged: a live region mounted before its text changed, which
 * screen readers announce (a region inserted with its text already in it may not be announced).
 */
async function expectAnnounced(page: Page, text: string): Promise<void> {
  const region = status(page, text)
  await expect(region).toBeVisible()
  const mounted = await region.evaluate((element) => (element as unknown as { __orielStatus?: boolean }).__orielStatus === true)
  expect(mounted, 'the status region was mounted before its message').toBe(true)
}

/** A field with an error is marked invalid and described by the error's text. */
async function expectFieldError(page: Page, label: string, message: string): Promise<void> {
  await expect(field(page, label)).toHaveAttribute('aria-invalid', 'true')
  await expect(field(page, label)).toHaveAccessibleDescription(message)
}

/** On a settings page its tab is the one current page; the header's Settings marks the current section. */
async function expectSettingsTab(page: Page, tab: string): Promise<void> {
  await expect(page.locator('[aria-current="page"]')).toHaveCount(1)
  await expect(nav(page, NAVS.settings).getByRole('link', { name: tab, exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(nav(page, NAVS.main).getByRole('link', { name: LINKS.settings, exact: true })).toHaveAttribute('aria-current', 'true')
}

/** Registers a new user and ends on the Verify email page. */
async function register(page: Page, email: string, name: string = USER.name): Promise<void> {
  await open(page, URLS.register)
  await expect(heading(page, HEADINGS.register)).toBeVisible()
  await field(page, LABELS.name).fill(name)
  await field(page, LABELS.email).fill(email)
  await field(page, LABELS.password).fill(PASSWORD)
  await field(page, LABELS.confirmPassword).fill(PASSWORD)
  await button(page, BUTTONS.register).click()
  await expect(heading(page, HEADINGS.verifyEmail)).toBeVisible()
}

/** Opens the newest verification link from the mail log and ends on the dashboard. */
async function verify(page: Page, kit: Kit, email: string): Promise<void> {
  await open(page, await mailLink(kit.dir, email, MAIL_SUBJECTS.verifyEmail, '/verify-email/'))
  // `?verified=1` is the fallback of VerifyEmailController's intended(): after registering, `verified` has stored
  // /dashboard as the intended URL, which wins (Laravel's behaviour).
  await expect(page).toHaveURL(/\/dashboard(\?verified=1)?$/)
  await expect(heading(page, HEADINGS.dashboard)).toBeVisible()
}

/** A registered, verified, signed-in user on the dashboard. */
async function signUp(page: Page, kit: Kit, name?: string): Promise<string> {
  const email = uniqueEmail(kit.name)
  await register(page, email, name)
  await verify(page, kit, email)
  return email
}

async function logIn(page: Page, email: string, password: string): Promise<void> {
  await open(page, URLS.login)
  await expect(heading(page, HEADINGS.login)).toBeVisible()
  await field(page, LABELS.email).fill(email)
  await field(page, LABELS.password).fill(password)
  await button(page, BUTTONS.login).click()
}

/** Log out from the user menu (the signed-in pages) or the Verify email page's button. */
async function logOut(page: Page): Promise<void> {
  const menu = page.locator(MENUS.user)
  if ((await menu.count()) > 0) await menu.locator('summary').click()
  await button(page, BUTTONS.logout).click()
  await expect(page).toHaveURL(URLS.home)
}

test('a guest asking for the dashboard is sent to the login page', async ({ page, kit }) => {
  await open(page, URLS.dashboard)
  await expect(page).toHaveURL(URLS.login)
  await expect(heading(page, HEADINGS.login)).toBeVisible()
  await expect(page).toHaveTitle(tabTitle(TITLES.login, kit.name))
  await expect(page.getByRole('link', { name: LINKS.forgotPassword })).toBeVisible()
  await expect(page.getByRole('link', { name: LINKS.signUp })).toBeVisible()
})

test('a visit to another page sets its title and focuses its first field', async ({ page, kit }) => {
  await open(page, URLS.login)
  await expect(field(page, LABELS.email)).toBeFocused()
  await page.getByRole('link', { name: LINKS.signUp }).click()
  await expect(heading(page, HEADINGS.register)).toBeVisible()
  await expect(page).toHaveTitle(tabTitle(TITLES.register, kit.name))
  // Live's o:navigate, like Livewire's wire:navigate, leaves autofocus to full page loads.
  if (kit.name !== 'live') await expect(field(page, LABELS.name)).toBeFocused()

  // The empty status region takes no room: the form sits the layout's 32px gap below the heading block.
  await expect(page.getByRole('status'), 'Register keeps one status region').toHaveCount(1)
  const block = await heading(page, HEADINGS.register).locator('..').boundingBox()
  const form = await page.locator('form').boundingBox()
  expect(Math.round(form!.y - (block!.y + block!.height))).toBe(32)
})

test('register, verify the email address from the mail, and resend the link', async ({ page, kit }) => {
  const email = uniqueEmail(kit.name)
  await register(page, email)
  await expect(page).toHaveURL(URLS.verifyEmail)
  await expect(page).toHaveTitle(tabTitle(TITLES.verifyEmail, kit.name))
  await markStatusRegion(page)
  await button(page, BUTTONS.resendVerification).click()
  await expectAnnounced(page, MESSAGES.verificationLinkSent)
  await verify(page, kit, email)
  await expect(page.locator(MENUS.user).locator('summary')).toContainText(USER.firstName)
})

test('log out, a wrong password, then log in to the page that was asked for', async ({ page, kit }) => {
  const email = await signUp(page, kit)
  await logOut(page)
  await expect(page.getByRole('link', { name: LINKS.logIn })).toBeVisible()

  await logIn(page, email, 'not-the-password')
  await expect(page.getByText(MESSAGES.failed)).toBeVisible()
  await expectFieldError(page, LABELS.email, MESSAGES.failed)
  await expect(field(page, LABELS.password)).not.toHaveAttribute('aria-invalid')
  await expect(page).toHaveURL(URLS.login)

  await open(page, URLS.password)
  await expect(page).toHaveURL(URLS.login)
  await field(page, LABELS.email).fill(email)
  await field(page, LABELS.password).fill(PASSWORD)
  await button(page, BUTTONS.login).click()
  await expect(page).toHaveURL(URLS.password)
  await expect(heading(page, HEADINGS.password)).toBeVisible()
})

test('forgot password: the mail link resets the password, and the new one works', async ({ page, kit }) => {
  const email = await signUp(page, kit)
  await logOut(page)

  await open(page, URLS.login)
  await page.getByRole('link', { name: LINKS.forgotPassword }).click()
  await expect(heading(page, HEADINGS.forgotPassword)).toBeVisible()
  await page.waitForLoadState('networkidle')
  await field(page, LABELS.email).fill(email)
  await markStatusRegion(page)
  await button(page, BUTTONS.sendResetLink).click()
  await expectAnnounced(page, MESSAGES.resetLinkSent)

  await open(page, await mailLink(kit.dir, email, MAIL_SUBJECTS.resetPassword, '/reset-password/'))
  await expect(heading(page, HEADINGS.resetPassword)).toBeVisible()
  await expect(field(page, LABELS.resetEmail)).toHaveValue(email)
  await field(page, LABELS.password).fill(NEW_PASSWORD)
  await field(page, LABELS.confirmPassword).fill(NEW_PASSWORD)
  await button(page, BUTTONS.resetPassword).click()
  await expect(page).toHaveURL(URLS.login)
  await expect(status(page, MESSAGES.passwordReset)).toBeVisible()

  await logIn(page, email, NEW_PASSWORD)
  await expect(page).toHaveURL(URLS.dashboard)
})

test('profile and password settings', async ({ page, kit }) => {
  const email = await signUp(page, kit)
  await open(page, URLS.profile)
  await expect(heading(page, HEADINGS.profile)).toBeVisible()
  await expect(page).toHaveTitle(tabTitle(TITLES.profile, kit.name))
  await expectSettingsTab(page, LINKS.profileTab)
  await field(page, LABELS.name).fill('Grace Example')
  await markStatusRegion(page)
  await button(page, BUTTONS.save).click()
  await expectAnnounced(page, MESSAGES.saved)
  // The user menu shows the new name at once, without a reload.
  await expect(page.locator(`${MENUS.user} summary`)).toContainText('Grace')
  await page.reload({ waitUntil: 'networkidle' })
  await expect(field(page, LABELS.name)).toHaveValue('Grace Example')

  await nav(page, NAVS.settings).getByRole('link', { name: LINKS.passwordTab, exact: true }).click()
  await expect(heading(page, HEADINGS.password)).toBeVisible()
  await expect(page).toHaveTitle(tabTitle(TITLES.password, kit.name))
  await expectSettingsTab(page, LINKS.passwordTab)
  await page.waitForLoadState('networkidle')
  await markStatusRegion(page)
  await field(page, LABELS.currentPassword).fill('not-the-password')
  await field(page, LABELS.newPassword).fill(NEW_PASSWORD)
  await field(page, LABELS.confirmPassword).fill(NEW_PASSWORD)
  await button(page, BUTTONS.savePassword).click()
  await expect(page.getByText(MESSAGES.wrongPassword)).toBeVisible()
  await expectFieldError(page, LABELS.currentPassword, MESSAGES.wrongPassword)

  await field(page, LABELS.currentPassword).fill(PASSWORD)
  await field(page, LABELS.newPassword).fill(NEW_PASSWORD)
  await field(page, LABELS.confirmPassword).fill(NEW_PASSWORD)
  await button(page, BUTTONS.savePassword).click()
  await expectAnnounced(page, MESSAGES.saved)
  await expect(field(page, LABELS.currentPassword)).not.toHaveAttribute('aria-invalid')

  await logOut(page)
  await logIn(page, email, NEW_PASSWORD)
  await expect(page).toHaveURL(URLS.dashboard)
})

test('delete the account: a wrong password is refused, the right one signs out for good', async ({ page, kit }) => {
  const email = await signUp(page, kit)
  await open(page, URLS.profile)
  const asked: string[] = []
  page.on('dialog', (dialog) => {
    asked.push(dialog.message())
    void dialog.accept()
  })
  await expect(heading(page, HEADINGS.deleteAccount)).toBeVisible()
  await field(page, LABELS.password).fill('not-the-password')
  await button(page, BUTTONS.deleteAccount).click()
  await expect(page.getByText(MESSAGES.wrongPassword)).toBeVisible()
  await expectFieldError(page, LABELS.password, MESSAGES.wrongPassword)
  await expect(page).toHaveURL(URLS.profile)

  await field(page, LABELS.password).fill(PASSWORD)
  await button(page, BUTTONS.deleteAccount).click()
  await expect(page).toHaveURL(URLS.home)

  await logIn(page, email, PASSWORD)
  await expect(page.getByText(MESSAGES.failed)).toBeVisible()
  // Live asks before each delete (the wrong password's too, which then gets the error); the Inertia kits don't ask.
  expect(asked).toEqual(kit.name === 'live' ? [MESSAGES.confirmDelete, MESSAGES.confirmDelete] : [])
})

test('the nav moves between Dashboard and Settings without reloading the document', async ({ page, kit }) => {
  await signUp(page, kit)
  await page.evaluate(() => ((window as unknown as { __orielMarker: number }).__orielMarker = 42))
  const marker = () => page.evaluate(() => (window as unknown as { __orielMarker?: number }).__orielMarker)

  await nav(page, NAVS.main).getByRole('link', { name: LINKS.settings, exact: true }).click()
  await expect(page).toHaveURL(URLS.profile)
  await expect(heading(page, HEADINGS.profile)).toBeVisible()
  await expectSettingsTab(page, LINKS.profileTab)
  expect(await marker()).toBe(42)

  await nav(page, NAVS.main).getByRole('link', { name: LINKS.dashboard, exact: true }).click()
  await expect(page).toHaveURL(URLS.dashboard)
  await expect(heading(page, HEADINGS.dashboard)).toBeVisible()
  await expect(page).toHaveTitle(tabTitle(TITLES.dashboard, kit.name))
  await expect(nav(page, NAVS.main).getByRole('link', { name: LINKS.dashboard, exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(nav(page, NAVS.main).getByRole('link', { name: LINKS.settings, exact: true })).not.toHaveAttribute('aria-current')
  expect(await marker()).toBe(42)
})

test('server-rendered pages are hydrated in place', async ({ page, kit }) => {
  test.skip(!kit.ssr, 'the kit does not render on the server')
  // The server-rendered document already carries the page's title, first.
  const html = await (await page.request.get(URLS.login)).text()
  expect(/<title[^>]*>([^<]*)<\/title>/.exec(html)?.[1]).toBe(tabTitle(TITLES.login, kit.name))
  const login = await gotoAndCheckHydration(page, URLS.login)
  expect(login.total).toBeGreaterThan(0)
  expect(login.kept).toBe(login.total)

  await signUp(page, kit)
  const dashboard = await gotoAndCheckHydration(page, URLS.dashboard)
  expect(dashboard.total).toBeGreaterThan(0)
  expect(dashboard.kept).toBe(dashboard.total)
})

test('the user menu shows the user, and closes on Escape, on a click outside and after a choice', async ({ page, kit }) => {
  const email = await signUp(page, kit)
  const menu = page.locator(MENUS.user)
  const summary = menu.locator('summary')

  await summary.click()
  await expect(menu.getByText(USER.name, { exact: true })).toBeVisible()
  await expect(menu.getByText(email, { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).not.toHaveAttribute('open')
  await expect(summary).toBeFocused()

  await summary.click()
  await heading(page, HEADINGS.dashboard).click()
  await expect(menu).not.toHaveAttribute('open')

  await summary.click()
  await menu.getByRole('link', { name: LINKS.settings, exact: true }).click()
  await expect(page).toHaveURL(URLS.profile)
  await expect(menu).not.toHaveAttribute('open')

  // Tabbing out of the open menu closes it too.
  await summary.click()
  await expect(menu).toHaveAttribute('open')
  const focusInMenu = () => menu.evaluate((element) => element.contains(document.activeElement))
  for (let presses = 0; presses < 10 && (await focusInMenu()); presses++) await page.keyboard.press('Tab')
  expect(await focusInMenu(), 'focus left the menu').toBe(false)
  await expect(menu).not.toHaveAttribute('open')
})

test('Settings → Appearance: Dark, Light and System, applied before the first paint', async ({ page, kit }) => {
  await signUp(page, kit)
  await nav(page, NAVS.main).getByRole('link', { name: LINKS.settings, exact: true }).click()
  await expect(heading(page, HEADINGS.profile)).toBeVisible()
  await nav(page, NAVS.settings).getByRole('link', { name: LINKS.appearanceTab, exact: true }).click()
  await expect(page).toHaveURL(URLS.appearance)
  await expect(heading(page, HEADINGS.appearance)).toBeVisible()
  await expect(page).toHaveTitle(tabTitle(TITLES.appearance, kit.name))
  await expectSettingsTab(page, LINKS.appearanceTab)
  const html = page.locator('html')
  const choice = (name: string) => page.getByRole('main').getByRole('button', { name, exact: true })
  // New apps start on System.
  await expect(choice(BUTTONS.system)).toHaveAttribute('aria-pressed', 'true')

  await page.emulateMedia({ colorScheme: 'light' })
  await choice(BUTTONS.dark).click()
  await expect(html).toHaveClass(/(^| )dark( |$)/)
  await expect(choice(BUTTONS.dark)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Dark theme' })).toHaveAttribute('aria-pressed', 'true')
  expect((await page.context().cookies()).find((cookie) => cookie.name === 'appearance')?.value).toBe('dark')
  // The server renders the choice: the document is dark before any script runs.
  expect(await (await page.request.get(URLS.dashboard)).text()).toMatch(/<html[^>]* class="dark"/)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(html).toHaveClass(/(^| )dark( |$)/)
  await expect(choice(BUTTONS.dark)).toHaveAttribute('aria-pressed', 'true')

  await choice(BUTTONS.light).click()
  await expect(html).not.toHaveClass(/(^| )dark( |$)/)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(html).not.toHaveClass(/(^| )dark( |$)/)

  await choice(BUTTONS.system).click()
  await expect(html).not.toHaveClass(/(^| )dark( |$)/)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(html).toHaveClass(/(^| )dark( |$)/)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(html).toHaveClass(/(^| )dark( |$)/)
})

test('the stored appearance shows from the first load, and a change in another tab follows', async ({ page, kit }) => {
  await signUp(page, kit)
  await page.emulateMedia({ colorScheme: 'light' })
  const html = page.locator('html')
  const choice = (on: Page, name: string) => on.getByRole('main').getByRole('button', { name, exact: true })
  const icon = (on: Page, name: string) => on.getByRole('button', { name: `${name} theme`, exact: true })

  // Without the cookie, the browser's stored choice is applied and every switch shows it.
  await open(page, URLS.appearance)
  await page.context().clearCookies({ name: 'appearance' })
  await page.evaluate(() => localStorage.setItem('appearance', 'dark'))
  await page.reload({ waitUntil: 'networkidle' })
  await expect(html).toHaveClass(/(^| )dark( |$)/)
  await expect(icon(page, BUTTONS.dark)).toHaveAttribute('aria-pressed', 'true')
  await expect(choice(page, BUTTONS.dark)).toHaveAttribute('aria-pressed', 'true')

  // A choice in one tab reaches the other's page and switches.
  const other = await page.context().newPage()
  await other.emulateMedia({ colorScheme: 'light' })
  await open(other, URLS.appearance)
  await expect(other.locator('html')).toHaveClass(/(^| )dark( |$)/)
  await choice(page, BUTTONS.light).click()
  await expect(other.locator('html')).not.toHaveClass(/(^| )dark( |$)/)
  await expect(icon(other, BUTTONS.light)).toHaveAttribute('aria-pressed', 'true')
  await expect(choice(other, BUTTONS.light)).toHaveAttribute('aria-pressed', 'true')
  await other.close()
})

test('a Copy button with no clipboard (plain http) stays on Copy, with no error', async ({ page, kit }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => undefined, configurable: true })
  })
  await signUp(page, kit)
  const copy = page.getByRole('button', { name: /Copy$/ }).first()
  await copy.click()
  // Let the click's promise settle before the console guard looks.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)))
  await expect(copy).toHaveText(/Copy$/)
  await expect(copy.locator('xpath=following-sibling::*[1]')).toBeEmpty()
})

test('a Copy button copies its command, says Copied for two seconds and announces it', async ({ page, kit }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await signUp(page, kit)
  const command = (await page.getByRole('button', { name: /Copy$/ }).first().locator('code').textContent())!
  // Found by its command: its name ends in Copied for a while.
  const copy = page.getByRole('button', { name: command })
  // The polite live region right after the button, in the page (and empty) before anything is copied.
  const region = copy.locator('xpath=following-sibling::*[1]')
  await expect(region).toHaveAttribute('aria-live', 'polite')
  await expect(region).toBeEmpty()
  await region.evaluate((element) => ((element as unknown as { __orielRegion: boolean }).__orielRegion = true))

  await copy.click()
  await expect(copy).toHaveText(new RegExp(`${MESSAGES.copied}$`))
  await expect(region).toHaveText(MESSAGES.copied)
  expect(await region.evaluate((element) => (element as unknown as { __orielRegion?: boolean }).__orielRegion), 'the region was in place before its message').toBe(true)
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(command)

  await expect(copy).toHaveText(/Copy$/, { timeout: 4000 })
  await expect(region).toBeEmpty()
})

test("the dashboard's checklist ticks itself, and keeps the manual tick", async ({ page, kit }) => {
  await signUp(page, kit)
  await expect(heading(page, HEADINGS.gettingStarted)).toBeVisible()
  await expect(page.getByText(MESSAGES.steps(2))).toBeVisible()
  const tests = page.getByLabel('Run the tests', { exact: true })
  await expect(tests).not.toBeChecked()
  await tests.check()
  await expect(page.getByText(MESSAGES.steps(3))).toBeVisible()
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByLabel('Run the tests', { exact: true })).toBeChecked()
  await expect(page.getByText(MESSAGES.steps(3))).toBeVisible()
})

test('on a phone the navigation folds into the menu, and no page is wider than the screen', async ({ page, kit }) => {
  await signUp(page, kit)
  await page.setViewportSize({ width: 390, height: 844 })
  const width = () => page.evaluate(() => document.documentElement.scrollWidth)
  expect(await width(), 'the dashboard at 390 px').toBeLessThanOrEqual(390)
  await expect(nav(page, NAVS.main)).toBeHidden()
  await page.locator(MENUS.navigation).locator('summary').click()
  await nav(page, NAVS.main).getByRole('link', { name: LINKS.settings, exact: true }).click()
  await expect(page).toHaveURL(URLS.profile)
  await expect(page.locator(MENUS.navigation)).not.toHaveAttribute('open')
  expect(await width(), 'the profile page at 390 px').toBeLessThanOrEqual(390)
  await open(page, URLS.appearance)
  expect(await width(), 'the appearance page at 390 px').toBeLessThanOrEqual(390)
})
