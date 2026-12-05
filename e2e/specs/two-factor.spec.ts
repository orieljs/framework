import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { BUTTONS, HEADINGS, LABELS, LINKS, MESSAGES, NAVS, PASSWORD, tabTitle, TITLES, TWO_FACTOR, URLS } from '../contract'
import { expect, test } from '../support/fixtures'
import { button, expectFieldError, expectSettingsTab, field, heading, logIn, logOut, nav, open, signUp } from '../support/flows'
import { gotoAndCheckHydration } from '../support/hydration'
import { totp, wrongCode } from '../support/totp'

// Two-factor in every browser kit (Laravel's kits, with Fortify's two-factor): the settings page asks for the
// password first, an authenticator app is set up with its first code, and logging in then asks for a code or a
// recovery code. A fresh user per test; codes come from e2e/support/totp.ts, apart from the framework's.

const recoveryCodes = async (page: Page): Promise<string[]> =>
  (await page.getByRole('list', { name: TWO_FACTOR.recoveryCodes }).getByRole('listitem').allTextContents()).map((code) => code.trim())

/**
 * The recovery codes once a whole new set shows: eight, none of them from `previous`. A page that mounts again shows no
 * list for a moment, and the set before the change can still be on screen, so neither counts.
 */
async function newRecoveryCodes(page: Page, previous: string[] = []): Promise<string[]> {
  let codes: string[] = []
  await expect
    .poll(async () => {
      codes = await recoveryCodes(page)
      return codes.length === 8 && codes.every((code) => !previous.includes(code))
    })
    .toBe(true)
  return codes
}

const tab = (page: Page, name: string) => nav(page, NAVS.settings).getByRole('link', { name, exact: true })

/** Answers the password confirmation when the page asked for it, and ends on the page that asked. */
async function confirmPasswordIfAsked(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle')
  if (!page.url().endsWith(URLS.confirmPassword)) return
  await field(page, LABELS.password).fill(PASSWORD)
  await button(page, BUTTONS.confirmPassword).click()
  await expect(page).not.toHaveURL(new RegExp(`${URLS.confirmPassword}$`))
}

/** Settings → Two-factor, confirming the password if it's asked for. */
async function openTwoFactor(page: Page): Promise<void> {
  await open(page, URLS.twoFactor)
  await confirmPasswordIfAsked(page)
  await expect(page).toHaveURL(URLS.twoFactor)
  await expect(heading(page, HEADINGS.twoFactor)).toBeVisible()
}

/** Sets up an authenticator app for the signed-in user; returns its secret and the recovery codes shown. */
async function setUpApp(page: Page): Promise<{ secret: string; codes: string[] }> {
  await openTwoFactor(page)
  await button(page, BUTTONS.enableTwoFactor).click()
  await expect(page.getByRole('img', { name: TWO_FACTOR.qrCode })).toBeVisible()
  const secret = await field(page, LABELS.setupKey).inputValue()
  await field(page, LABELS.code).fill(totp(secret))
  await button(page, BUTTONS.confirmCode).click()
  return { secret, codes: await newRecoveryCodes(page) }
}

/** Logs in with the password and ends on the challenge, asking for a code from the app. */
async function logInToChallenge(page: Page, email: string): Promise<void> {
  await logIn(page, email, PASSWORD)
  await expect(page).toHaveURL(URLS.twoFactorChallenge)
  await expect(heading(page, HEADINGS.challenge)).toBeVisible()
  await page.waitForLoadState('networkidle')
}

/** On the challenge: switches to a recovery code and sends `code`. */
async function sendRecoveryCode(page: Page, code: string): Promise<void> {
  await button(page, BUTTONS.useRecoveryCode).click()
  await expect(heading(page, HEADINGS.recoveryChallenge)).toBeVisible()
  await field(page, LABELS.recoveryCode).fill(code)
  await button(page, BUTTONS.continue).click()
}

test('Settings → Two-factor asks for the password first, then not again for a while', async ({ page, kit }) => {
  await signUp(page, kit)
  await open(page, URLS.profile)
  await tab(page, LINKS.twoFactorTab).click()
  await expect(page).toHaveURL(URLS.confirmPassword)
  await expect(heading(page, HEADINGS.confirmPassword)).toBeVisible()
  await expect(page).toHaveTitle(tabTitle(TITLES.confirmPassword, kit.name))
  await page.waitForLoadState('networkidle')

  await field(page, LABELS.password).fill('not-the-password')
  await button(page, BUTTONS.confirmPassword).click()
  await expectFieldError(page, LABELS.password, MESSAGES.passwordIncorrect)

  await field(page, LABELS.password).fill(PASSWORD)
  await button(page, BUTTONS.confirmPassword).click()
  await expect(page).toHaveURL(URLS.twoFactor)
  await expect(heading(page, HEADINGS.twoFactor)).toBeVisible()
  await expect(page).toHaveTitle(tabTitle(TITLES.twoFactor, kit.name))
  await expectSettingsTab(page, LINKS.twoFactorTab)
  await expect(button(page, BUTTONS.enableTwoFactor)).toBeVisible()

  await tab(page, LINKS.profileTab).click()
  await expect(heading(page, HEADINGS.profile)).toBeVisible()
  await tab(page, LINKS.twoFactorTab).click()
  await expect(page).toHaveURL(URLS.twoFactor)
  await expect(heading(page, HEADINGS.twoFactor)).toBeVisible()

  // Four tabs fit a phone.
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'the two-factor page at 390 px').toBeLessThanOrEqual(390)
})

test('set up an authenticator app, then log in through the challenge to the page that was asked for', async ({ page, kit }) => {
  const email = await signUp(page, kit)
  await openTwoFactor(page)
  await button(page, BUTTONS.enableTwoFactor).click()
  const qrCode = page.getByRole('img', { name: TWO_FACTOR.qrCode })
  await expect(qrCode).toBeVisible()
  await expect(qrCode).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/)
  const secret = await field(page, LABELS.setupKey).inputValue()
  expect(secret).toMatch(/^[A-Z2-7]{32}$/)
  await expect(field(page, LABELS.setupKey)).toHaveAttribute('readonly', '')

  await field(page, LABELS.code).fill(wrongCode(secret))
  await button(page, BUTTONS.confirmCode).click()
  await expectFieldError(page, LABELS.code, MESSAGES.invalidCode)
  await field(page, LABELS.code).fill(totp(secret))
  await button(page, BUTTONS.confirmCode).click()
  const codes = await newRecoveryCodes(page)

  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: LINKS.downloadCodes, exact: true }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe(TWO_FACTOR.codesFile)
  expect((await readFile(await file.path(), 'utf8')).split(/\r?\n/).filter(Boolean)).toEqual(codes)

  // The codes are shown once.
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByRole('list', { name: TWO_FACTOR.recoveryCodes })).toHaveCount(0)
  await expect(button(page, BUTTONS.disableTwoFactor)).toBeVisible()

  await logOut(page)
  await open(page, URLS.password)
  await expect(page).toHaveURL(URLS.login)
  await logInToChallenge(page, email)
  await expect(page).toHaveTitle(tabTitle(TITLES.twoFactorChallenge, kit.name))
  await field(page, LABELS.code).fill(wrongCode(secret))
  await button(page, BUTTONS.continue).click()
  await expectFieldError(page, LABELS.code, MESSAGES.invalidCode)
  // The code that confirmed the app is spent, as in Fortify: the app's next one signs in (within the window).
  await field(page, LABELS.code).fill(totp(secret, Date.now() + 30_000))
  await button(page, BUTTONS.continue).click()
  await expect(page).toHaveURL(URLS.password)
  await expect(heading(page, HEADINGS.password)).toBeVisible()
})

test('a recovery code logs in once', async ({ page, kit }) => {
  const email = await signUp(page, kit)
  const { codes } = await setUpApp(page)
  await logOut(page)

  await logInToChallenge(page, email)
  await sendRecoveryCode(page, codes[0]!)
  await expect(page).toHaveURL(URLS.dashboard)
  await logOut(page)

  await logInToChallenge(page, email)
  await sendRecoveryCode(page, codes[0]!)
  await expectFieldError(page, LABELS.recoveryCode, MESSAGES.invalidRecoveryCode)
  await expect(page).toHaveURL(URLS.twoFactorChallenge)
})

test('regenerated codes replace the old ones; turning two-factor off logs in with the password alone', async ({ page, kit }) => {
  const email = await signUp(page, kit)
  const { codes: old } = await setUpApp(page)
  await button(page, BUTTONS.regenerateCodes).click()
  const between = await newRecoveryCodes(page, old)
  // A second change while the codes show brings its own set.
  await button(page, BUTTONS.regenerateCodes).click()
  const fresh = await newRecoveryCodes(page, between)
  expect(fresh.filter((code) => old.includes(code))).toEqual([])
  await logOut(page)

  await logInToChallenge(page, email)
  await sendRecoveryCode(page, old[0]!)
  await expectFieldError(page, LABELS.recoveryCode, MESSAGES.invalidRecoveryCode)
  await field(page, LABELS.recoveryCode).fill(fresh[0]!)
  await button(page, BUTTONS.continue).click()
  await expect(page).toHaveURL(URLS.dashboard)

  await openTwoFactor(page)
  await button(page, BUTTONS.disableTwoFactor).click()
  await expect(button(page, BUTTONS.enableTwoFactor)).toBeVisible()
  await logOut(page)
  await logIn(page, email, PASSWORD)
  await expect(page).toHaveURL(URLS.dashboard)
})

test('after logging out, Back brings back neither the setup key nor the recovery codes', async ({ page, kit }) => {
  await signUp(page, kit)
  const { secret, codes } = await setUpApp(page)
  // The browser keeps each page's state for Back: the page's props, and the codes on the screen aren't among them.
  const shownState = await page.evaluate(() => JSON.stringify(window.history.state ?? null))
  for (const value of [secret, ...codes]) expect(shownState, 'the history state while the codes show').not.toContain(value)
  await logOut(page)

  await page.goBack()
  await page.waitForLoadState('networkidle')
  const html = await page.content()
  const state = await page.evaluate(() => JSON.stringify(window.history.state ?? null))
  for (const value of [secret, ...codes]) {
    expect(html, 'the page after Back').not.toContain(value)
    expect(state, 'its history state').not.toContain(value)
  }
})

/** Settings → Two-factor with an app being set up; returns the setup key the page shows. */
async function startSetup(page: Page): Promise<string> {
  await openTwoFactor(page)
  await button(page, BUTTONS.enableTwoFactor).click()
  await expect(field(page, LABELS.setupKey)).toHaveValue(/^[A-Z2-7]{32}$/)
  return field(page, LABELS.setupKey).inputValue()
}

/** Neither the page nor its history state holds any of `values`. */
async function expectNoneShown(page: Page, values: string[], where: string): Promise<void> {
  const html = await page.content()
  const state = await page.evaluate(() => JSON.stringify(window.history.state ?? null))
  for (const value of values) {
    expect(html, `${where}: the page`).not.toContain(value)
    expect(state, `${where}: its history state`).not.toContain(value)
  }
}

test.describe('on plain http', () => {
  // http on an address other than localhost: not a secure context, so no crypto.subtle and no clipboard.
  test.use({ baseURL: async ({ kit }, use) => use(kit.lanURL) })

  test('the two-factor page works on plain http away from localhost', async ({ page, kit }) => {
    const email = await signUp(page, kit)
    expect(await page.evaluate(() => window.isSecureContext), 'the LAN address is not a secure context').toBe(false)
    const { secret, codes } = await setUpApp(page)
    expect(codes).toHaveLength(8)
    await logOut(page)
    await logInToChallenge(page, email)
    // The code that confirmed the app is spent: the app's next one signs in.
    await field(page, LABELS.code).fill(totp(secret, Date.now() + 30_000))
    await button(page, BUTTONS.continue).click()
    await expect(page).toHaveURL(URLS.dashboard)
  })
})

test('after the session ends without a log out, Back shows neither the setup key nor the codes', async ({ page, kit }) => {
  await signUp(page, kit)
  const secret = await startSetup(page)
  await tab(page, LINKS.profileTab).click()
  await expect(heading(page, HEADINGS.profile)).toBeVisible()
  // The session ends without the logout visit (it expired, or another device ended it): the cookies are gone.
  await page.context().clearCookies()
  await page.goBack()
  await expect(heading(page, HEADINGS.login)).toBeVisible()
  await expectNoneShown(page, [secret], 'after Back')
})

test('a password confirmation that ran out while the page was open asks for the password again, then shows the setup', async ({ page, kit }) => {
  test.skip(kit.name === 'live', "The Live kit renders its setup on the server; a Live update's 423 is the Live client's, tested in tests/LiveClient")
  const email = await signUp(page, kit)
  await startSetup(page)
  await tab(page, LINKS.profileTab).click()
  await expect(heading(page, HEADINGS.profile)).toBeVisible()
  // Another tab logs out and in again: the new session has no password confirmation.
  const other = await page.context().newPage()
  await open(other, URLS.dashboard)
  await logOut(other)
  await logIn(other, email, PASSWORD)
  await expect(other).toHaveURL(URLS.dashboard)
  await other.close()

  await page.goBack()
  await expect(page).toHaveURL(URLS.confirmPassword)
  await field(page, LABELS.password).fill(PASSWORD)
  await button(page, BUTTONS.confirmPassword).click()
  await expect(page).toHaveURL(URLS.twoFactor)
  await expect(field(page, LABELS.setupKey)).toHaveValue(/^[A-Z2-7]{32}$/)
})

test('a page put away for Back drops the setup key and the codes, and fetches them again when it comes back', async ({ page, kit }) => {
  await signUp(page, kit)
  const secret = await startSetup(page)
  const transition = (type: 'pagehide' | 'pageshow') =>
    page.evaluate((type) => void window.dispatchEvent(new PageTransitionEvent(type, { persisted: true })), type)

  await transition('pagehide')
  await expect(field(page, LABELS.setupKey)).toHaveCount(0)
  await expect(page.getByRole('img', { name: TWO_FACTOR.qrCode })).toHaveCount(0)
  expect(await page.content()).not.toContain(secret)
  // The Live kit drops them for good (data-secret): its page loads again when it comes back.
  if (kit.name === 'live') return
  await transition('pageshow')
  await expect(field(page, LABELS.setupKey)).toHaveValue(secret)

  await field(page, LABELS.code).fill(totp(secret))
  await button(page, BUTTONS.confirmCode).click()
  const codes = page.getByRole('list', { name: TWO_FACTOR.recoveryCodes })
  await expect(codes).toBeVisible()
  await transition('pagehide')
  await expect(codes).toHaveCount(0)
  await transition('pageshow')
  await expect(codes).toBeVisible()
})

test('the setup key reaches the browser only as no-store JSON, and the page the server renders holds none', async ({ page, kit }) => {
  test.skip(kit.name === 'live', 'The Live kit renders its setup on the server, in a private field')
  await signUp(page, kit)
  const secret = await startSetup(page)

  const html = await (await page.request.get(URLS.twoFactor)).text()
  expect(html, 'the page as the server sends it').not.toContain(secret)
  const key = await page.request.get(URLS.twoFactorSecretKey, { headers: { Accept: 'application/json' } })
  expect(key.headers()['cache-control']).toBe('no-store')
  expect(await key.json()).toEqual({ secretKey: secret })

  if (!kit.ssr) return
  expect(html, 'rendered on the server, setting up').toContain('Scan the QR code with your authenticator app')
  // Not by class: the kits' production builds scramble class names.
  const form = await gotoAndCheckHydration(page, URLS.twoFactor, 'main form')
  expect(form.total).toBeGreaterThan(0)
  expect(form.kept, "the confirm form the server rendered is the page's").toBe(form.total)
  await expect(field(page, LABELS.setupKey)).toHaveValue(secret)
})

test('a wrong code at Confirm fetches neither the QR code nor the setup key again', async ({ page, kit }) => {
  await signUp(page, kit)
  const secret = await startSetup(page)
  // The Inertia kits' JSON routes; the Live kit fetches nothing, so it has none to see.
  const fetched: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.endsWith('/two-factor/qr-code') || path.endsWith('/two-factor/secret-key')) fetched.push(path)
  })
  await field(page, LABELS.code).fill(wrongCode(secret))
  await button(page, BUTTONS.confirmCode).click()
  await expectFieldError(page, LABELS.code, MESSAGES.invalidCode)
  await page.waitForLoadState('networkidle')
  expect(fetched).toEqual([])
})

test('every new setup starts with an empty code and no error', async ({ page, kit }) => {
  await signUp(page, kit)
  const first = await startSetup(page)
  await field(page, LABELS.code).fill(wrongCode(first))
  await button(page, BUTTONS.confirmCode).click()
  await expectFieldError(page, LABELS.code, MESSAGES.invalidCode)

  // Cancel, then Enable: a new setup, without the old error.
  await button(page, BUTTONS.cancel).click()
  await button(page, BUTTONS.enableTwoFactor).click()
  await expect(field(page, LABELS.setupKey)).toHaveValue(/^[A-Z2-7]{32}$/)
  const second = await field(page, LABELS.setupKey).inputValue()
  expect(second).not.toBe(first)
  await expect(field(page, LABELS.code)).toHaveValue('')
  await expect(field(page, LABELS.code)).not.toHaveAttribute('aria-invalid', 'true')

  // Confirm, Disable, Enable: the old code isn't back, not even after a wrong one.
  await field(page, LABELS.code).fill(totp(second))
  await button(page, BUTTONS.confirmCode).click()
  await expect(page.getByRole('list', { name: TWO_FACTOR.recoveryCodes })).toBeVisible()
  await button(page, BUTTONS.disableTwoFactor).click()
  await button(page, BUTTONS.enableTwoFactor).click()
  await expect(field(page, LABELS.setupKey)).toHaveValue(/^[A-Z2-7]{32}$/)
  await expect(field(page, LABELS.code)).toHaveValue('')
  await field(page, LABELS.code).fill(wrongCode(await field(page, LABELS.setupKey).inputValue()))
  await button(page, BUTTONS.confirmCode).click()
  await expectFieldError(page, LABELS.code, MESSAGES.invalidCode)
  await expect(field(page, LABELS.code)).toHaveValue('')
})

test('switching between a code and a recovery code moves the focus to the field shown', async ({ page, kit }) => {
  test.skip(kit.name === 'live', "U2: the Live kit's challenge focus is unconfirmed and not a beta.0 row")
  const email = await signUp(page, kit)
  await setUpApp(page)
  await logOut(page)
  await logInToChallenge(page, email)

  await button(page, BUTTONS.useRecoveryCode).focus()
  await page.keyboard.press('Enter')
  await expect(field(page, LABELS.recoveryCode)).toBeFocused()
  await button(page, BUTTONS.useCode).focus()
  await page.keyboard.press('Enter')
  await expect(field(page, LABELS.code)).toBeFocused()
})
