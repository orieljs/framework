import { AuthFactory, Hasher } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import type { BuiltinRule } from '../parse'

/** `current_password` / `current_password:<guard>`: the value is the signed-in user's password (Laravel). */
export const authRules: Record<string, BuiltinRule> = {
  current_password: {
    validate: async (ctx) => {
      const guard = inject(AuthFactory).guard(ctx.parameters[0])
      if (await guard.guest()) return false
      const user = await guard.user()
      return user !== undefined && typeof ctx.value === 'string' && inject(Hasher).check(ctx.value, user.getAuthPassword())
    },
    messageKey: () => 'current_password',
  },
}
