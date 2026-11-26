import { AuthenticatableModel, Authorizable, HasApiTokens, Model, Notifiable, type CastDefinition, type HasFactory } from '@orieljs/framework'
import type UserFactory from '../../database/factories/UserFactory'

export class User extends HasApiTokens(Notifiable(Authorizable(AuthenticatableModel(Model)))) {
  declare static factory: HasFactory<UserFactory>

  protected override fillable: string[] = ['name', 'email', 'password']
  protected override hidden: string[] = ['password', 'two_factor_secret', 'two_factor_recovery_codes', 'remember_token']
  protected override casts: Readonly<Record<string, CastDefinition>> = { email_verified_at: 'datetime', password: 'hashed', two_factor_confirmed_at: 'datetime' }
}
