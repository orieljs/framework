import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { BUTTONS, HEADINGS, LABELS, LINKS, MESSAGES, NAVS, PASSWORD, tabTitle, TITLES, TWO_FACTOR, URLS } from '../contract'
import { expect, test } from '../support/fixtures'
import { button, expectFieldError, expectSettingsTab, field, heading, logIn, logOut, nav, open, signUp } from '../support/flows'
import { totp, wrongCode } from '../support/totp'

// Two-factor in every browser kit (Laravel's kits, with Fortify's two-factor): the settings page asks for the
// password first, an authenticator app is set up with its first code, and logging in then asks for a code or a
// recovery code. A fresh user per test; codes come from e2e/support/totp.ts, apart from the framework's.

const recoveryCodes = async (page: Page): Promise<string[]> =>
  (await page.getByRole('list', { name: TWO_FACTOR.recoveryCodes }).getByRole('listitem').allTextContents()).map((code) => code.trim())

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
  await expect(page.getByRole('list', { name: TWO_FACTOR.recoveryCodes })).toBeVisible()
  return { secret, codes: await recoveryCodes(page) }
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
  await expect(page.getByRole('list', { name: TWO_FACTOR.recoveryCodes })).toBeVisible()
  const codes = await recoveryCodes(page)
  expect(codes).toHaveLength(8)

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
  await field(page, LABELS.code).fill(totp(secret))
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
  await expect.poll(() => recoveryCodes(page)).not.toEqual(old)
  const fresh = await recoveryCodes(page)
  expect(fresh).toHaveLength(8)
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
  // The browser keeps each page's state for Back: encrypted, so the codes on the screen aren't in it as text.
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
