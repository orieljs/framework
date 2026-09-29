import { AppLayout } from '../layouts/app'

export default async function PostsIndex({ posts, appName }: { posts: Array<{ title: string }>; appName: string }) {
  const titles = await Promise.resolve(posts.map((post) => post.title))
  return (
    <AppLayout title={`${appName}: Posts`}>
      <ul>{titles.map((title) => <li>{title}</li>)}</ul>
    </AppLayout>
  )
}
