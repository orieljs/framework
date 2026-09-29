import type { View } from '@orieljs/contracts'

/** Renders another view inline (Blade's @include). */
export default function Page({ nav }: { nav: View }) {
  return <div>{nav}<main>page</main></div>
}
