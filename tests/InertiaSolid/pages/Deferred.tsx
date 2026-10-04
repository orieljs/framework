export default function Deferred(props: { slow?: string }) {
  return (
    <main data-page="Conformance/Deferred">
      <span data-testid="slow">{props.slow ?? 'loading'}</span>
    </main>
  )
}
