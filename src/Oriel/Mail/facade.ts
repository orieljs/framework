import type { MailManager as MailManagerContract } from '@orieljs/contracts'
import { MailManager as MailManagerToken } from '@orieljs/contracts'
import { facade } from '@orieljs/support'

export const Mail = facade<MailManagerContract>(MailManagerToken)
