// `npm create @orieljs` (and `pnpm create @orieljs`, `bun create @orieljs`, `yarn create @orieljs`) runs this bin. It
// runs create-oriel-app, its one dependency at exactly its own version, in this process: the arguments, the prompts,
// the package manager it detects and the exit code are create-oriel-app's own.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** create-oriel-app's package.json, as installed next to this package, or undefined when it is missing. */
function installedManifest(): string | undefined {
  try {
    return createRequire(import.meta.url).resolve('create-oriel-app/package.json')
  } catch {
    return undefined
  }
}

const manifest = installedManifest()
if (manifest === undefined) {
  process.stderr.write('@orieljs/create could not find create-oriel-app, which it runs: reinstall @orieljs/create.\n')
  process.exitCode = 1
} else {
  const { bin } = JSON.parse(readFileSync(manifest, 'utf8')) as { bin: Record<string, string> }
  await import(pathToFileURL(join(dirname(manifest), bin['create-oriel-app']!)).href)
}
