#!/usr/bin/env node
// Type-checks every TypeScript program in the monorepo, stopping at the first failure. The root program has no DOM
// lib; browser packages and their tests have their own programs, checked by their framework's checker, and so does the
// VS Code extension (the host's `vscode` types).
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const bin = (name) => join(root, 'node_modules', '.bin', name)

const programs = [
  ['tsc', ['-p', 'tsconfig.json']],
  ...['InertiaClient', 'InertiaReact', 'InertiaVue', 'InertiaSvelte', 'InertiaSolid', 'LiveClient'].map((name) => ['tsc', ['-p', `src/Oriel/${name}/tsconfig.json`]]),
  ['ngc', ['-p', 'src/Oriel/InertiaAngular/tsconfig.json', '--noEmit']],
  ...['InertiaReact', 'InertiaSolid', 'LiveClient', 'Integration/Live', 'Appearance', 'KitScripts'].map((name) => ['tsc', ['-p', `tests/${name}/tsconfig.json`]]),
  ['vue-tsc', ['-p', 'tests/InertiaVue/tsconfig.json']],
  ['svelte-check', ['--tsconfig', './tsconfig.json', '--threshold', 'error'], 'tests/InertiaSvelte'],
  ['ngc', ['-p', 'tests/InertiaAngular/tsconfig.json', '--noEmit']],
  ['tsc', ['-p', 'e2e/tsconfig.json']],
  ['tsc', ['-p', 'src/Oriel/VSCode/tsconfig.json']],
]

for (const [command, args, cwd = '.'] of programs) {
  console.log(`> ${command} ${args.join(' ')}${cwd === '.' ? '' : ` (in ${cwd})`}`)
  const result = spawnSync(bin(command), args, { cwd: join(root, cwd), stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
