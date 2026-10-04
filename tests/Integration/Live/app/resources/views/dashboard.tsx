import { Live } from '@orieljs/framework'
import Layout from './components/layouts/app'
import PostCount from '../../app/Live/PostCount'

export default function Dashboard() {
  return (
    <Layout title="Dashboard">
      <h1 id="heading">Dashboard</h1>
      <Live component="posts.create-post" />
      <Live component={PostCount} />
      <a id="to-counter" href="/counter" o:navigate>
        Counter
      </a>
    </Layout>
  )
}
