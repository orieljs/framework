import { redirect, request, Route, StartSession, VerifyCsrfToken, view } from '@orieljs/framework'
import { liveClientBundle } from '../../bundle'
import Announcer from '../app/Live/Announcer'
import BrowserConfirmations from '../app/Live/BrowserConfirmations'
import { BrowserCached, BrowserLazy, BrowserUploads } from '../app/Live/BrowserStories'
import Confirmations from '../app/Live/Confirmations'
import ContactForm from '../app/Live/ContactForm'
import Counter from '../app/Live/Counter'
import LazyPage from '../app/Live/LazyPage'
import Pages from '../app/Live/Pages'
import PageTwo from '../app/Live/PageTwo'
import OwnFormOnce from '../app/Live/OwnFormOnce'
import PageWideSubmit from '../app/Live/PageWideSubmit'
import Poller from '../app/Live/Poller'
import { ScriptsDeployed, ScriptsOne, ScriptsSlow, ScriptsThree, ScriptsTrackedOne, ScriptsTrackedTwo, ScriptsTwo } from '../app/Live/ScriptPages'
import Shortcuts from '../app/Live/Shortcuts'
import Toggle from '../app/Live/Toggle'
import TypedActions from '../app/Live/TypedActions'
import Uploads from '../app/Live/Uploads'

Route.get('/counter', Counter)
Route.get('/form', ContactForm)
Route.get('/poll', Poller)
Route.get('/events', () => view('events'))
Route.get('/one', Pages)
Route.get('/two', PageTwo)
Route.get('/toggle', Toggle)
Route.get('/shortcuts', Shortcuts)
Route.get('/page-wide-submit', PageWideSubmit)
Route.get('/own-form-once', OwnFormOnce)
Route.get('/confirm', Confirmations)
Route.get('/announce', Announcer)
Route.get('/typed-actions', TypedActions)
Route.get('/uploads', Uploads)
Route.get('/lazy', LazyPage)
Route.get('/browser/confirm', BrowserConfirmations)
Route.get('/browser/uploads', BrowserUploads)
Route.get('/browser/lazy', BrowserLazy)
// Cached at a CDN, as a docs page is: no session, so no cookie (cache.headers caches only a response without one).
Route.get('/browser/cached', BrowserCached).middleware('cache.headers:public;s_maxage=60').withoutMiddleware(StartSession, VerifyCsrfToken)
Route.get('/browser/scripts/one', ScriptsOne)
Route.get('/browser/scripts/two', ScriptsTwo)
Route.get('/browser/scripts/head.js', () => new Response("window.headLoaded = true\nwindow.ran.push('head')", { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } }))
Route.get('/browser/scripts/three', ScriptsThree)
Route.get('/browser/scripts/slow', ScriptsSlow)
Route.get('/browser/scripts/deployed', ScriptsDeployed)
Route.get('/browser/scripts/tracked-one', ScriptsTrackedOne)
Route.get('/browser/scripts/tracked-two', ScriptsTrackedTwo)
Route.get('/browser/scripts/tracked.js', () => new Response("window.ran.push('tracked')", { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } }))
// An open redirect, as an app might have one: o:navigate must not run the page it leads to in this origin.
Route.get('/browser/scripts/out', () => redirect(String(request().query('to'))))
Route.get('/browser/scripts/slow.js', async () => {
  await new Promise((resolve) => setTimeout(resolve, 800))
  return new Response("window.ran.push('slow head')", { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } })
})
// The client bundle, as a static file is served: no session, so it sets no cookie (a page's own response does).
Route.get('/live.js', async () => new Response(await liveClientBundle(), { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } })).withoutMiddleware(
  StartSession,
  VerifyCsrfToken,
)
