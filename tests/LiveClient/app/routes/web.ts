import { Route, view } from '@orieljs/framework'
import { liveClientBundle } from '../../bundle'
import Announcer from '../app/Live/Announcer'
import BrowserConfirmations from '../app/Live/BrowserConfirmations'
import Confirmations from '../app/Live/Confirmations'
import ContactForm from '../app/Live/ContactForm'
import Counter from '../app/Live/Counter'
import Pages from '../app/Live/Pages'
import PageTwo from '../app/Live/PageTwo'
import Poller from '../app/Live/Poller'
import Shortcuts from '../app/Live/Shortcuts'
import Toggle from '../app/Live/Toggle'
import TypedActions from '../app/Live/TypedActions'

Route.get('/counter', Counter)
Route.get('/form', ContactForm)
Route.get('/poll', Poller)
Route.get('/events', () => view('events'))
Route.get('/one', Pages)
Route.get('/two', PageTwo)
Route.get('/toggle', Toggle)
Route.get('/shortcuts', Shortcuts)
Route.get('/confirm', Confirmations)
Route.get('/announce', Announcer)
Route.get('/typed-actions', TypedActions)
Route.get('/browser/confirm', BrowserConfirmations)
Route.get('/live.js', async () => new Response(await liveClientBundle(), { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } }))
