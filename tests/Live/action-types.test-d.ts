import { Model } from '@orieljs/database'
import { Component, WithPagination } from '@orieljs/live'
import { expectTypeOf, test } from 'vitest'

/** A model whose attributes are declared, as the generated model types declare them. */
class ActionUser extends Model {
  declare id: number
  declare name: string
}

class Users extends WithPagination(Component) {
  status = ''

  async grantAdmin(id: number): Promise<void> {
    void id
  }

  rename(id: number, name: string): void {
    void [id, name]
  }

  increment(by = 1): void {
    void by
  }

  tag(...names: string[]): void {
    void names
  }

  render() {
    const user = new ActionUser()
    expectTypeOf(this.$action(this.grantAdmin, user.id)).toEqualTypeOf<string>()
    this.$action(this.rename, user.id, user.name)
    this.$action(this.increment)
    this.$action(this.increment, 2)
    this.$action(this.tag)
    this.$action(this.tag, 'a', 'b')
    this.$action(this.gotoPage, 3)
    // @ts-expect-error a string where grantAdmin takes a number (the blog's revokeAdmin("5"))
    this.$action(this.grantAdmin, String(user.id))
    // @ts-expect-error the argument is missing
    this.$action(this.grantAdmin)
    // @ts-expect-error one argument too many
    this.$action(this.increment, 1, 2)
    // @ts-expect-error the arguments in the wrong order
    this.$action(this.rename, user.name, user.id)
    // @ts-expect-error a property is not a method
    this.$action(this.status)
    return ''
  }
}

test('$action() is typed against the method it names', () => {
  expectTypeOf<Users['$action']>().toBeFunction()
  expectTypeOf(new Users().$action).returns.toEqualTypeOf<string>()
})
