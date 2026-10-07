import { createHash } from 'node:crypto'
import { Event, url, Verified } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

const sha1 = (value: string) => createHash('sha1').update(value).digest('hex')

/** The link VerifyEmail mails: signed for 60 minutes, with the user's id and the sha1 of their email. */
const verificationUrl = (user: User, hash = sha1(user.email), expiration: Date | number = 3600) =>
  url().temporarySignedRoute('verification.verify', expiration, { id: user.id, hash })

test('email can be verified', async () => {
  const user = await User.factory().unverified().create()
  const events = Event.fake([Verified])

  const response = await t.actingAs(user).get(verificationUrl(user))

  events.assertDispatched(Verified)
  expect((await user.fresh())!.hasVerifiedEmail()).toBe(true)
  response.assertRedirect('/dashboard?verified=1')
})

test('email is not verified with invalid hash', async () => {
  const user = await User.factory().unverified().create()

  ;(await t.actingAs(user).get(verificationUrl(user, sha1('wrong-email')))).assertForbidden()

  expect((await user.fresh())!.hasVerifiedEmail()).toBe(false)
})

test("a user cannot verify with another user's link", async () => {
  const user = await User.factory().unverified().create()
  const other = await User.factory().unverified().create()

  ;(await t.actingAs(user).get(verificationUrl(other))).assertForbidden()

  expect((await user.fresh())!.hasVerifiedEmail()).toBe(false)
})

test('an edited or expired link is refused (signed middleware)', async () => {
  const user = await User.factory().unverified().create()
  const signed = verificationUrl(user)

  ;(await t.actingAs(user).get(signed.replace(/signature=(.)/, (_, c: string) => `signature=${c === '0' ? '1' : '0'}`))).assertForbidden()
  ;(await t.actingAs(user).get(verificationUrl(user, sha1(user.email), new Date(Date.now() - 1000)))).assertForbidden()

  expect((await user.fresh())!.hasVerifiedEmail()).toBe(false)
})

test('a guest is sent to the login page', async () => {
  const user = await User.factory().unverified().create()

  ;(await t.get(verificationUrl(user))).assertRedirect('/login')
})

test('an already verified user goes to the dashboard without a second Verified event', async () => {
  const user = await User.factory().create()
  const events = Event.fake([Verified])

  ;(await t.actingAs(user).get(verificationUrl(user))).assertRedirect('/dashboard?verified=1')

  events.assertNotDispatched(Verified)
})

test('the link is throttled: six visits a minute', async () => {
  const user = await User.factory().unverified().create()
  const link = verificationUrl(user, sha1('wrong-email'))

  for (let i = 0; i < 6; i++) (await t.actingAs(user).get(link)).assertForbidden()

  ;(await t.actingAs(user).get(link)).assertTooManyRequests()
})
