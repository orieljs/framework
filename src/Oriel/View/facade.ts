import { ViewFactory, type Token } from '@orieljs/contracts'
import { facade } from '@orieljs/support'
import type { Factory } from './Factory'

/** The View facade: View.make(), View.exists(), View.share(), View.composer(), View.first(), View.addNamespace(). */
export const View = facade(ViewFactory as unknown as Token<Factory>)
