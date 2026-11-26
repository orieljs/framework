import type { Page } from '@playwright/test'
import { BUTTONS, HEADINGS, LABELS, LINKS, MAIL_SUBJECTS, MENUS, NAVS, PASSWORD, URLS, USER } from '../contract'
import { expect, type Kit } from './fixtures'
import { mailLink, uniqueEmail } from './mail'

// The steps the specs share: opening pages, the contract's locators, and signing up, in and out.

/** Opens a page and waits for the network to settle: typing before hydration could submit a plain HTML form. */
export async function open(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'networkidle' })
}

export const field = (page: Page, label: string) => page.getByLabel(label, { exact: true })
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
export const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })
export const nav = (page: Page, name: string) => page.getByRole('navigation', { name })

/** Tags the page's one status region, so expectAnnounced() can tell that it was in place before its message came. */
export async function markStatusRegion(page: Page): Promise<void> {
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
export async function expectAnnounced(page: Page, text: string): Promise<void> {
  const region = status(page, text)
  await expect(region).toBeVisible()
  const mounted = await region.evaluate((element) => (element as unknown as { __orielStatus?: boolean }).__orielStatus === true)
  expect(mounted, 'the status region was mounted before its message').toBe(true)
}

/** A field with an error is marked invalid and described by the error's text. */
export async function expectFieldError(page: Page, label: string, message: string): Promise<void> {
  await expect(field(page, label)).toHaveAttribute('aria-invalid', 'true')
  await expect(field(page, label)).toHaveAccessibleDescription(message)
}

/** On a settings page its tab is the one current page; the header's Settings marks the current section. */
export async function expectSettingsTab(page: Page, tab: string): Promise<void> {
  await expect(page.locator('[aria-current="page"]')).toHaveCount(1)
  await expect(nav(page, NAVS.settings).getByRole('link', { name: tab, exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(nav(page, NAVS.main).getByRole('link', { name: LINKS.settings, exact: true })).toHaveAttribute('aria-current', 'true')
}

/** Registers a new user and ends on the Verify email page. */
export async function register(page: Page, email: string, name: string = USER.name): Promise<void> {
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
export async function verify(page: Page, kit: Kit, email: string): Promise<void> {
  await open(page, await mailLink(kit.dir, email, MAIL_SUBJECTS.verifyEmail, '/verify-email/'))
  // `?verified=1` is the fallback of VerifyEmailController's intended(): after registering, `verified` has stored
  // /dashboard as the intended URL, which wins (Laravel's behaviour).
  await expect(page).toHaveURL(/\/dashboard(\?verified=1)?$/)
  await expect(heading(page, HEADINGS.dashboard)).toBeVisible()
}

/** A registered, verified, signed-in user on the dashboard. */
export async function signUp(page: Page, kit: Kit, name?: string): Promise<string> {
  const email = uniqueEmail(kit.name)
  await register(page, email, name)
  await verify(page, kit, email)
  return email
}

export async function logIn(page: Page, email: string, password: string): Promise<void> {
  await open(page, URLS.login)
  await expect(heading(page, HEADINGS.login)).toBeVisible()
  await field(page, LABELS.email).fill(email)
  await field(page, LABELS.password).fill(password)
  await button(page, BUTTONS.login).click()
}

/** Log out from the user menu (the signed-in pages) or the Verify email page's button. */
export async function logOut(page: Page): Promise<void> {
  const menu = page.locator(MENUS.user)
  if ((await menu.count()) > 0) await menu.locator('summary').click()
  await button(page, BUTTONS.logout).click()
  await expect(page).toHaveURL(URLS.home)
}
