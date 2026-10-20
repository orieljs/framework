import { request, route, type Renderable } from '@orieljs/framework'
import { appearanceClass } from '../../partials/appearance'
import Head from '../../partials/head'
import Brand from '../brand'

/**
 * The guest pages' document (log in, register, password reset, email verification): the sky, the brand with Log in
 * and Register (except the page's own, and none once signed in), then the page's card (auth-page).
 */
export default async function AuthLayout({ title, children }: { title?: string; children?: Renderable }) {
  const guest = (await request().user()) === undefined

  return (
    <html lang="en" class={appearanceClass()}>
      <Head title={title} />
      <body class="min-h-screen antialiased">
        <div class="sky">
          <header class="sky-header">
            <Brand href="/" />
            {guest ? (
              <nav aria-label="Guest" class="flex items-center gap-2.5">
                {request().routeIs('login') ? null : (
                  <a class="btn btn-ghost" href={route('login', undefined, false)} o:navigate>
                    Log in
                  </a>
                )}
                {request().routeIs('register') ? null : (
                  <a class="btn btn-sm" href={route('register', undefined, false)} o:navigate>
                    Register
                  </a>
                )}
              </nav>
            ) : null}
          </header>
          {children}
        </div>
      </body>
    </html>
  )
}
