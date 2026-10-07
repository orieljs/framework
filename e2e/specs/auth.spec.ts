import type { Page } from '@playwright/test'
import { BUTTONS, HEADINGS, LABELS, LINKS, MAIL_SUBJECTS, MESSAGES, NAVS, URLS } from '../contract'
import { expect, test, type Kit } from '../support/fixtures'
import { gotoAndCheckHydration } from '../support/hydration'
import { mailLink, uniqueEmail } from '../support/mail'

// The auth flow every browser kit passes unchanged (Laravel's v1.0.1 starter kits): role and label locators, the
// contract's strings, a fresh user per test.

const PASSWORD = 'password-1234'
const NEW_PASSWORD = 'password-5678'

/** Opens a page and waits for the network to settle: typing before hydration could submit a plain HTML form. */
async function open(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'networkidle' })
}

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })

/** Registers a new user and ends on the Verify email page. */
async function register(page: Page, email: string, name = 'Ada Example'): Promise<void> {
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

async function logOut(page: Page): Promise<void> {
  await button(page, BUTTONS.logout).click()
  await expect(page).toHaveURL(URLS.home)
}

test('a guest asking for the dashboard is sent to the login page', async ({ page }) => {
  await open(page, URLS.dashboard)
  await expect(page).toHaveURL(URLS.login)
  await expect(heading(page, HEADINGS.login)).toBeVisible()
  await expect(page.getByRole('link', { name: LINKS.forgotPassword })).toBeVisible()
  await expect(page.getByRole('link', { name: LINKS.signUp })).toBeVisible()
})

test('register, verify the email address from the mail, and resend the link', async ({ page, kit }) => {
  const email = uniqueEmail(kit.name)
  await register(page, email)
  await expect(page).toHaveURL(URLS.verifyEmail)
  await button(page, BUTTONS.resendVerification).click()
  await expect(status(page, MESSAGES.verificationLinkSent)).toBeVisible()
  await verify(page, kit, email)
  await expect(page.getByText('Ada Example')).toBeVisible()
})

test('log out, a wrong password, then log in to the page that was asked for', async ({ page, kit }) => {
  const email = await signUp(page, kit)
  await logOut(page)
  await expect(page.getByRole('link', { name: LINKS.logIn })).toBeVisible()

  await logIn(page, email, 'not-the-password')
  await expect(page.getByText(MESSAGES.failed)).toBeVisible()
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
  await button(page, BUTTONS.sendResetLink).click()
  await expect(status(page, MESSAGES.resetLinkSent)).toBeVisible()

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
  await field(page, LABELS.name).fill('Grace Example')
  await button(page, BUTTONS.save).click()
  await expect(status(page, MESSAGES.saved)).toBeVisible()
  await page.reload({ waitUntil: 'networkidle' })
  await expect(field(page, LABELS.name)).toHaveValue('Grace Example')

  await page.getByRole('navigation', { name: NAVS.settings }).getByRole('link', { name: LINKS.passwordTab, exact: true }).click()
  await expect(heading(page, HEADINGS.password)).toBeVisible()
  await page.waitForLoadState('networkidle')
  await field(page, LABELS.currentPassword).fill('not-the-password')
  await field(page, LABELS.newPassword).fill(NEW_PASSWORD)
  await field(page, LABELS.confirmPassword).fill(NEW_PASSWORD)
  await button(page, BUTTONS.savePassword).click()
  await expect(page.getByText(MESSAGES.wrongPassword)).toBeVisible()

  await field(page, LABELS.currentPassword).fill(PASSWORD)
  await field(page, LABELS.newPassword).fill(NEW_PASSWORD)
  await field(page, LABELS.confirmPassword).fill(NEW_PASSWORD)
  await button(page, BUTTONS.savePassword).click()
  await expect(status(page, MESSAGES.saved)).toBeVisible()

  await logOut(page)
  await logIn(page, email, NEW_PASSWORD)
  await expect(page).toHaveURL(URLS.dashboard)
})

test('delete the account: a wrong password is refused, the right one signs out for good', async ({ page, kit }) => {
  const email = await signUp(page, kit)
  await open(page, URLS.profile)
  await expect(heading(page, HEADINGS.deleteAccount)).toBeVisible()
  await field(page, LABELS.password).fill('not-the-password')
  await button(page, BUTTONS.deleteAccount).click()
  await expect(page.getByText(MESSAGES.wrongPassword)).toBeVisible()
  await expect(page).toHaveURL(URLS.profile)

  await field(page, LABELS.password).fill(PASSWORD)
  await button(page, BUTTONS.deleteAccount).click()
  await expect(page).toHaveURL(URLS.home)

  await logIn(page, email, PASSWORD)
  await expect(page.getByText(MESSAGES.failed)).toBeVisible()
})

test('the nav moves between Dashboard and Settings without reloading the document', async ({ page, kit }) => {
  await signUp(page, kit)
  await page.evaluate(() => ((window as unknown as { __orielMarker: number }).__orielMarker = 42))
  const marker = () => page.evaluate(() => (window as unknown as { __orielMarker?: number }).__orielMarker)

  await page.getByRole('navigation', { name: NAVS.main }).getByRole('link', { name: LINKS.settings, exact: true }).click()
  await expect(page).toHaveURL(URLS.profile)
  await expect(heading(page, HEADINGS.profile)).toBeVisible()
  expect(await marker()).toBe(42)

  await page.getByRole('navigation', { name: NAVS.main }).getByRole('link', { name: LINKS.dashboard, exact: true }).click()
  await expect(page).toHaveURL(URLS.dashboard)
  await expect(heading(page, HEADINGS.dashboard)).toBeVisible()
  expect(await marker()).toBe(42)
})

test('server-rendered pages are hydrated in place', async ({ page, kit }) => {
  test.skip(!kit.ssr, 'the kit does not render on the server')
  const login = await gotoAndCheckHydration(page, URLS.login)
  expect(login.total).toBeGreaterThan(0)
  expect(login.kept).toBe(login.total)

  await signUp(page, kit)
  const dashboard = await gotoAndCheckHydration(page, URLS.dashboard)
  expect(dashboard.total).toBeGreaterThan(0)
  expect(dashboard.kept).toBe(dashboard.total)
})
