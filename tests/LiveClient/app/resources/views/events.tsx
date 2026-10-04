import { Live } from '@orieljs/live'
import Layout from './components/layouts/app'
import Receiver from '../../app/Live/Receiver'
import Sender from '../../app/Live/Sender'

export default function Events() {
  return (
    <Layout title="Events">
      <Live component={Sender} />
      <Live component={Receiver} o:key="first" />
      <Live component={Receiver} o:key="second" />
    </Layout>
  )
}
