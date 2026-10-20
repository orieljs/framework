import { env } from '@orieljs/framework'

export default {
  driver: env('HASH_DRIVER', 'bcrypt'),
  bcrypt: { rounds: Number(env('BCRYPT_ROUNDS', 12)), verify: true },
  argon: { memory: 65536, threads: 1, time: 4, verify: true },
  rehash_on_login: true,
}
