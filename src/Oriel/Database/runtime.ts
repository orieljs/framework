/** True when running on Bun (bun:sqlite is used instead of better-sqlite3). */
export const isBun = (): boolean => typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined'
