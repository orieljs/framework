import { Head, Link, route } from '@orieljs/inertia-solid'

const url = route as unknown as (name: string) => string

export default function Other(props: { title: string; auth: { user: { name: string } } }) {
  return (
    <main data-page="Conformance/Other">
      <Head title={props.title}>
        <meta name="description" content={`About ${props.title}`} />
      </Head>
      <span data-testid="title">{props.title}</span>
      <span data-testid="user">{props.auth.user.name}</span>
      <Link data-testid="link-home" href={url('home')}>Home</Link>
    </main>
  )
}
