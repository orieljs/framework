import { facade } from '@orieljs/support'
import { TwoFactorManager } from './TwoFactorManager'

/** The TwoFactor facade: attempt(), challenge(), verify(), and setting up the app and recovery codes. */
export const TwoFactor = facade(TwoFactorManager)
