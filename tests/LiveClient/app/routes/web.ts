import { Route, view } from '@orieljs/framework'
import ContactForm from '../app/Live/ContactForm'
import Counter from '../app/Live/Counter'
import Pages from '../app/Live/Pages'
import PageTwo from '../app/Live/PageTwo'
import Poller from '../app/Live/Poller'
import Shortcuts from '../app/Live/Shortcuts'
import Toggle from '../app/Live/Toggle'

Route.get('/counter', Counter)
Route.get('/form', ContactForm)
Route.get('/poll', Poller)
Route.get('/events', () => view('events'))
Route.get('/one', Pages)
Route.get('/two', PageTwo)
Route.get('/toggle', Toggle)
Route.get('/shortcuts', Shortcuts)
