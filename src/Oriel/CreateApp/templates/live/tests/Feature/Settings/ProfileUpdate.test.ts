import { Live, Notification, VerifyEmail } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import Logout from '../../../app/Live/Actions/Logout'
import DeleteUserForm from '../../../app/Live/Settings/DeleteUserForm'
import Profile from '../../../app/Live/Settings/Profile'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

/** The snapshots of the Live components on a page, by component name. */
function snapshots(html: string): Record<string, string> {
  const unescape = (value: string) => value.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  const found: Record<string, string> = {}
  for (const [, attribute] of html.matchAll(/o:snapshot="([^"]*)"/g)) {
    const snapshot = unescape(attribute!)
    found[(JSON.parse(snapshot) as { memo: { name: string } }).memo.name] = snapshot
  }
  return found
}

test('profile page is displayed', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings/profile'))
    .assertOk()
    .assertSee('Profile information')
    .assertSee('Delete account')
    .assertSee('<a class="nav-link" href="/settings/profile" aria-current="true" o:navigate>', false)
    .assertSee('<a href="/settings/profile" aria-current="page" o:navigate>Profile</a>', false)
    .assertSee('<a href="/settings/password" o:navigate>Password</a>', false)
    .assertSee('<a href="/settings/appearance" o:navigate>Appearance</a>', false)
})

test('/settings goes to the profile page', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings')).assertRedirect('/settings/profile')
})

test('profile-updated carries the new name and email', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(Profile)
  await component.set({ name: 'Grace Example', email: 'grace@example.com' })
  await component.call('updateProfileInformation')

  component.assertDispatched('profile-updated', { name: 'Grace Example', email: 'grace@example.com' })
})

test('profile information can be updated', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(Profile)
  component.assertSet('name', user.name).assertSet('email', user.email).assertDontSee('Saved')
  await component.set({ name: 'Test User', email: 'test@example.com' })
  await component.call('updateProfileInformation')

  component.assertHasNoErrors().assertSee('Saved').assertDispatched('profile-updated', { name: 'Test User', email: 'test@example.com' })

  await user.refresh()

  expect(user.name).toBe('Test User')
  expect(user.email).toBe('test@example.com')
  expect(user.email_verified_at).toBeNull()
})

test('"Saved" shows after a save, until the next request', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(Profile)
  await component.call('updateProfileInformation')
  component.assertSee('Saved')
  await component.refresh()

  component.assertDontSee('Saved')
})

test('email verification status is unchanged when the email address is unchanged', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(Profile)
  await component.set({ name: 'Test User', email: user.email })
  await component.call('updateProfileInformation')

  component.assertHasNoErrors()

  expect((await user.refresh()).email_verified_at).not.toBeNull()
})

test('an unverified user can ask for a new verification link from the profile page', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().unverified().create()

  t.actingAs(user)
  const component = await Live.test(Profile)
  component.assertSee('Your email address is unverified.')
  // Not a submit button: Enter in Name or Email must save the form, not click the link.
  component.assertSeeHtml('<button class="link" type="button" o:click-prevent="resendVerificationNotification">')
  await component.call('resendVerificationNotification')

  notifications.assertSentTo(user, VerifyEmail)
  component.assertSee('A new verification link has been sent to your email address.')
})

test('an already verified user asking for a new verification link goes to the dashboard', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(Profile)
  await component.call('resendVerificationNotification')

  component.assertRedirect('/dashboard')
  expect(component.effects().redirectUsingNavigate).toBe(true)
  notifications.assertNothingSent()
})

test('user can delete their account', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(DeleteUserForm)
  await component.set('password', 'password')
  await component.call('deleteUser')

  component.assertHasNoErrors().assertRedirect('/')
  // A full page load: `/` is the welcome page, outside the navigated body.
  expect(component.effects().redirectUsingNavigate).toBeUndefined()

  expect(await user.fresh()).toBeUndefined()
  await t.assertGuest()
})

test('correct password must be provided to delete account', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(DeleteUserForm)
  await component.set('password', 'wrong-password')
  await component.call('deleteUser')

  component.assertHasErrors(['password']).assertNoRedirect().assertSee('The password is incorrect.')

  expect(await user.fresh()).not.toBeUndefined()
})

test("a signed-out tab's update is refused by the page route's auth middleware", async () => {
  const user = await User.factory().create({ name: 'Ann Example' })
  const page = String((await t.actingAs(user).get('/settings/profile')).assertOk().getContent())
  const snapshot = snapshots(page)['settings.profile']!

  // Signed out elsewhere (another tab): the snapshot is still signed by the server.
  await (await Live.test(Logout)).call('logout')
  await t.assertGuest()

  const response = await t.postJson(
    '/oriel/live/update',
    { components: [{ snapshot, updates: { name: 'Mallory' }, calls: [{ method: 'updateProfileInformation', params: [] }] }] },
    { 'X-Oriel-Live': 'true' },
  )

  response.assertUnauthorized()
  expect((await user.fresh())!.name).toBe('Ann Example')
})
