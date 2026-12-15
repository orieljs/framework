// Ends as an `oriel` command does, and says how: end.ts <code> [<what is left>]. What can be left:
//   interval   a timer that goes on
//   rejects    work nobody waits for, which rejects a moment later
//   throws     the same, which throws
//   handled    `rejects`, in an app that ends with 1 on an unhandled rejection
//   pending    an entry still awaiting something that never comes
import { endProcess } from '@orieljs/support'

const [code, left] = process.argv.slice(2)
const exit = process.exit
process.exit = ((status?: number) => {
  console.log(`process.exit(${status})`)
  return exit(status)
}) as typeof exit
process.on('exit', (status) => console.log(`exit ${status}`))
if (left === 'interval') setInterval(() => {}, 1000)
if (left === 'rejects' || left === 'handled') setTimeout(() => void Promise.reject(new Error('too late')), 20)
if (left === 'throws') {
  setTimeout(() => {
    throw new Error('too late')
  }, 20)
}
if (left === 'handled') process.on('unhandledRejection', () => process.exit(1))

endProcess(Number(code))
if (left === 'pending') await new Promise(() => {})
