import { Live } from '@orieljs/live'
import Counter from '../../app/Live/Counter'

export default function Embedded() {
  return (
    <main>
      <Live component={Counter} count={5} />
      <Live component="posts.create-post" o:key="form" title="Draft" />
    </main>
  )
}
