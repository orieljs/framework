/** Database's zoneless UTC format: 'Y-m-d H:i:s', a 'T' separator and fractional seconds allowed. */
const ZONELESS = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/

/**
 * A timestamp read back from the database. Database writes Dates as zoneless UTC strings ('2026-09-25 04:30:00')
 * and its drivers return strings, so a zoneless string is UTC, never local time (a local parse makes every reset
 * token look hours old east of UTC). Dates pass through, numbers are epoch milliseconds, strings with a zone keep
 * it. null, undefined, '' and unparseable values give undefined.
 */
export function parseStoredDate(value: unknown): Date | undefined {
  if (value === null || value === undefined || value === '') return undefined
  let date: Date
  if (value instanceof Date) date = value
  else if (typeof value === 'number') date = new Date(value)
  else {
    const text = String(value)
    date = ZONELESS.test(text) ? new Date(`${text.replace(' ', 'T')}Z`) : new Date(text)
  }
  return Number.isNaN(date.getTime()) ? undefined : date
}
