import type { ValidationFactory } from '@orieljs/contracts'
import { ValidationFactory as ValidationFactoryToken } from '@orieljs/contracts'
import { facade } from '@orieljs/support'

/** Laravel's Validator facade: Validator.make(...)/Validator.extend(...), proxied to the resolved ValidationFactory. */
export const Validator = facade<ValidationFactory>(ValidationFactoryToken)
