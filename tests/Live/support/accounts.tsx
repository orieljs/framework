import { Auth, AuthManager, request } from '@orieljs/framework'
import { ConfigRepository, type Application, type Authenticatable } from '@orieljs/framework/contracts'
import { Component, Live } from '@orieljs/live'

/** A page behind auth: records who ran each action (request().user() needs the auth middleware to have run). */
export class Account extends Component {
  static calls: string[] = []

  save() {
    Account.calls.push(`save:${request().user<{ name: string }>()?.name ?? 'guest'}`)
  }

  async logout() {
    await Auth.logout()
  }

  render() {
    return <div>account</div>
  }
}

export class Badge extends Component {
  render() {
    return <span>badge</span>
  }
}

/** Mounts a child during an update, after reveal(). */
export class Reveal extends Component {
  shown = false

  reveal() {
    this.shown = true
  }

  render() {
    return <div>{this.shown ? <Live component={Badge} /> : null}</div>
  }
}

export interface TestUser extends Authenticatable {
  name: string
  verified: boolean
  hasVerifiedEmail(): boolean
}

/** A user for actingAs() (no database): verified unless `verified` is false. */
export function testUser(name = 'Ann', verified = true): TestUser {
  return {
    name,
    verified,
    getAuthIdentifierName: () => 'id',
    getAuthIdentifier: () => 1,
    getAuthPassword: () => '',
    getRememberToken: () => undefined,
    setRememberToken: () => undefined,
    getRememberTokenName: () => 'remember_token',
    hasVerifiedEmail() {
      return this.verified
    },
  }
}

/** The fixture app has no database: users come from actingAs() only, through an empty user provider. */
export function withoutUserTable(app: Application): void {
  app.make(AuthManager).provider('none', () => ({
    retrieveById: async () => undefined,
    retrieveByToken: async () => undefined,
    updateRememberToken: async () => undefined,
    retrieveByCredentials: async () => undefined,
    validateCredentials: async () => false,
  }))
  app.make(ConfigRepository).set('auth.providers.users', { driver: 'none' })
}

/** Shows and records the path of the request it renders in. */
export class Whereabouts extends Component {
  static paths: string[] = []

  visit() {
    Whereabouts.paths.push(request().path())
  }

  render() {
    return <p>{request().path()}</p>
  }
}
