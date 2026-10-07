import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ciWorkflow } from '../../src/Oriel/CreateApp/workflow'

const baseWorkflow = readFileSync(join(import.meta.dirname, '../../src/Oriel/CreateApp/templates/base/.github/workflows/ci.yml'), 'utf8')

describe('the app CI workflow', () => {
  test('the token is read-only', () => {
    expect(ciWorkflow({ pm: { name: 'npm' }, build: true })).toContain("on: [push, pull_request]\npermissions:\n  contents: read\njobs:")
  })

  test('templates/base carries the pnpm workflow the installer writes (the skeleton mirror is a pnpm app)', () => {
    expect(baseWorkflow).toBe(ciWorkflow({ pm: { name: 'pnpm', version: '10.34.5' }, build: false }))
  })

  test('pnpm: action-setup, the frozen lockfile, Node 22, Node 24 and Bun', () => {
    const yaml = ciWorkflow({ pm: { name: 'pnpm', version: '10.34.5' }, build: true })
    expect(yaml).toContain('      - uses: pnpm/action-setup@v4\n      - uses: actions/setup-node@v4\n')
    expect(yaml).toContain('          cache: pnpm\n')
    expect(yaml).toContain('        runtime: [node22, node24, bun]\n')
    expect(yaml).toContain('      - run: pnpm install --frozen-lockfile\n')
    expect(yaml).toContain('      - run: pnpm test\n        if: matrix.runtime != \'bun\'\n      - run: pnpm test:bun\n        if: matrix.runtime == \'bun\'\n')
    expect(yaml).toContain('      - run: pnpm build\n')
  })

  test('npm: npm ci and npm run', () => {
    const yaml = ciWorkflow({ pm: { name: 'npm', version: '11.17.0' }, build: true })
    expect(yaml).not.toContain('pnpm')
    expect(yaml).toContain('          cache: npm\n')
    expect(yaml).toContain('      - run: npm ci\n')
    expect(yaml).toContain('      - run: npm run typecheck\n')
    expect(yaml).toContain('      - run: npm test\n')
    expect(yaml).toContain('      - run: npm run build\n')
  })

  test('yarn: classic installs with --frozen-lockfile, Yarn 2+ enables corepack and uses --immutable', () => {
    expect(ciWorkflow({ pm: { name: 'yarn', version: '1.22.22' }, build: false })).toContain('      - run: yarn install --frozen-lockfile\n')
    const berry = ciWorkflow({ pm: { name: 'yarn', version: '4.9.2' }, build: false })
    expect(berry).toContain('      - run: corepack enable\n')
    expect(berry).toContain('      - run: yarn install --immutable\n')
  })

  test('bun: Bun only, with bun oriel', () => {
    const yaml = ciWorkflow({ pm: { name: 'bun', version: '1.4.2' }, build: true })
    expect(yaml).not.toContain('matrix')
    expect(yaml).toContain('    env:\n      RUNTIME: bun\n')
    expect(yaml).toContain('      - run: bun install --frozen-lockfile\n')
    expect(yaml).toContain('      - run: bun run test:bun\n')
    expect(yaml).toContain('      - run: bun run build\n')
    expect(yaml).toContain('      - run: $RUNTIME oriel key:generate\n')
  })

  test('the API kit (no build script) skips the build step; every app is served and answers /up', () => {
    const yaml = ciWorkflow({ pm: { name: 'npm' }, build: false })
    expect(yaml).not.toContain('build')
    expect(yaml).toContain('curl -sf --max-time 5 http://127.0.0.1:8000/up')
    expect(yaml).toContain('      - run: $RUNTIME oriel migrate --force\n')
  })
})
