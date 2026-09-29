export default function Welcome({ name }: { name?: string }) {
  return (
    <div>
      <h1>Welcome, {name ?? 'friend'}</h1>
      <p>Thanks for joining.</p>
    </div>
  )
}
