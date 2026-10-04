<script lang="ts">
  // A typed page as an app writes it: props from PageProps<'X'>, the live page from usePage<'X'>().
  import { usePage, type PageProps } from '@orieljs/inertia-svelte'

  let { post, auth, errors }: PageProps<'Posts/Show'> = $props()
  const current = usePage<'Posts/Show'>()
  const heading: string = $derived(`${current.props.post.id}: ${post.title}`)
  // @ts-expect-error: Posts/Show has no `posts` prop
  const missing = current.props.posts
</script>

<h1>{heading}</h1>
<p>{auth.user?.name ?? 'guest'}</p>
<p>{errors.title ?? ''}{missing}</p>
