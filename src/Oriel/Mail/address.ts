import type { Address, MailRecipient } from '@orieljs/contracts'

/** A MailRecipient is a bare string, an Address, or anything with `email` (+ optional `name`), such as a User model. */
export function normalizeAddress(recipient: MailRecipient): Address {
  if (typeof recipient === 'string') return { address: recipient }
  if ('address' in recipient) return { address: recipient.address, name: recipient.name }
  return { address: recipient.email, name: recipient.name }
}

export function normalizeAddresses(recipients: MailRecipient | MailRecipient[] | undefined): Address[] {
  if (recipients === undefined) return []
  const list = Array.isArray(recipients) ? recipients : [recipients]
  return list.map(normalizeAddress)
}

export function formatAddress(address: Address): string {
  return address.name ? `${address.name} <${address.address}>` : address.address
}
