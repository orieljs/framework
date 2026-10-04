import type { PageProps } from '@orieljs/inertia-react'

export default function Deferred(props: PageProps<'Conformance/Deferred'>) {
  return (
    <main data-page="Conformance/Deferred">
      <span data-testid="slow">{props.slow ?? 'loading'}</span>
    </main>
  )
}
