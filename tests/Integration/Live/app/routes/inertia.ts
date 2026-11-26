import { Auth, redirect, Route, StartSession, VerifyCsrfToken } from '@orieljs/framework'
import { liveClientBundle } from '../../../../LiveClient/bundle'
import WhoAmI from '../app/Live/WhoAmI'
import { ann } from '../app/Support/user'

const script = (code: string) => new Response(code, { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } })

Route.inertia('/home', 'Home')
Route.get('/who', WhoAmI)
Route.get('/sign-in', async () => {
  await Auth.login(ann)
  return redirect('/who')
})

// The two Vite inputs of an app with both: the Live client (and its start) for the Live layout, Inertia's for the root view.
Route.get('/live.js', async () => script(await liveClientBundle())).withoutMiddleware(StartSession, VerifyCsrfToken)
Route.get('/live-start.js', () => script("import { Live } from '/live.js'\nwindow.Live = Live\nLive.start()")).withoutMiddleware(StartSession, VerifyCsrfToken)
Route.get('/inertia.js', () => script('window.inertiaLoaded = true')).withoutMiddleware(StartSession, VerifyCsrfToken)
