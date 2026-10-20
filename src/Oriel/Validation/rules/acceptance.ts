import { Arr } from '@orieljs/support'
import type { BuiltinRule } from '../parse'
import { isEmptyValue } from '../parse'
import { otherAndValue, otherFieldMatches } from './dependent'

const ACCEPTED_VALUES: unknown[] = ['yes', 'on', 1, '1', true, 'true']
const DECLINED_VALUES: unknown[] = ['no', 'off', 0, '0', false, 'false']

/** Laravel's validateAccepted(): yes, on, 1, '1', true or 'true'. */
export const isAccepted = (value: unknown): boolean => !isEmptyValue(value) && ACCEPTED_VALUES.includes(value)

/** Laravel's validateDeclined(): no, off, 0, '0', false or 'false'. */
export const isDeclined = (value: unknown): boolean => !isEmptyValue(value) && DECLINED_VALUES.includes(value)

/** Whether the field the first parameter names is accepted (or declined), for the `_if_accepted` rules. */
export const otherAccepted = (data: Record<string, unknown>, field = ''): boolean => isAccepted(Arr.get(data, field))
export const otherDeclined = (data: Record<string, unknown>, field = ''): boolean => isDeclined(Arr.get(data, field))

export const acceptanceRules: Record<string, BuiltinRule> = {
  accepted: { implicit: true, validate: (ctx) => isAccepted(ctx.value), messageKey: () => 'accepted' },
  accepted_if: {
    implicit: true,
    validate: (ctx) => !otherFieldMatches(ctx) || isAccepted(ctx.value),
    messageKey: () => 'accepted_if',
    replacements: otherAndValue,
  },
  declined: { implicit: true, validate: (ctx) => isDeclined(ctx.value), messageKey: () => 'declined' },
  declined_if: {
    implicit: true,
    validate: (ctx) => !otherFieldMatches(ctx) || isDeclined(ctx.value),
    messageKey: () => 'declined_if',
    replacements: otherAndValue,
  },
}
