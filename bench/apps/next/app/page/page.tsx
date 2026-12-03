import { headers } from 'next/headers'
import { Suspense } from 'react'

/** The visit count proxy.ts kept in the session cookie, passed in a request header. */
async function Visits() {
  const visits = (await headers()).get('x-visits')
  return <p>{`Visits: ${visits}`}</p>
}

// Request-time content inside <Suspense>, as the default config (cacheComponents) requires.
export default function Page() {
  return (
    <main>
      <h1>Benchmark</h1>
      <Suspense>
        <Visits />
      </Suspense>
    </main>
  )
}
