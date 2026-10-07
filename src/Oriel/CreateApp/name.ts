import { builtinModules } from 'node:module'

/**
 * Why `name` can't be an app's package name (npm's rules for new packages), or undefined when it can. The name is
 * written into package.json and .env, so only these characters ever reach a generated file.
 */
export function invalidName(name: string): string | undefined {
  if (name.length === 0) return 'the name is empty'
  if (name.length > 214) return 'npm names are at most 214 characters'
  if (/^[._]/.test(name)) return 'npm names can not start with a dot or an underscore'
  if (name !== name.toLowerCase()) return 'npm names are lowercase'
  if (/\s/.test(name)) return 'npm names have no spaces'
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(name)) return 'npm names use only lowercase letters, digits, "-", "." and "_"'
  if (name === 'node_modules' || name === 'favicon.ico' || builtinModules.includes(name)) return `"${name}" is a reserved name`
  return undefined
}

/** A valid name close to `name` ("My App" → "my-app"), for the prompt's suggestion. */
export function toValidName(name: string): string {
  const valid = name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[._-]+/, '')
    .replace(/-+$/, '')
  return valid === '' || invalidName(valid) ? 'oriel-app' : valid
}
