// Run in a child process under plain Node or Bun, to see the runtime's own "not found" error rather than Vite's.
import { importOptional } from '../../../src/Oriel/Support/optionalPackage'

try {
  // @ts-expect-error not installed, on purpose
  await importOptional('oriel-no-such-package', 'This check', () => import('oriel-no-such-package'))
  console.log(JSON.stringify({ loaded: true }))
} catch (error) {
  const { name, message, packageName } = error as Error & { packageName?: string }
  console.log(JSON.stringify({ name, message, packageName }))
}
