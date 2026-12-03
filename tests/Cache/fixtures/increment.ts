// Counts one key many times at once in its own process: <dir> <key> <times>. For FileStore's cross-process test.
import { FileStore } from '@orieljs/framework'

const [dir, key, times] = process.argv.slice(2)
const store = new FileStore(dir!)
await Promise.all(Array.from({ length: Number(times) }, () => store.increment(key!, 1)))
