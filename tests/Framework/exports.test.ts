import * as framework from '@orieljs/framework'
import * as contracts from '@orieljs/framework/contracts'
import { expect, test } from 'vitest'

test('runtime API surface (update deliberately when adding exports)', () => {
  expect(Object.keys(framework).sort()).toEqual([
    'Application', 'ApplicationBuilder', 'Arr', 'BindingResolutionError', 'CircularDependencyError', 'ClassRegistry',
    'ClosureKernel', 'Collection', 'Container', 'ContainerNotAvailableError', 'LazyCollection', 'ProviderBootError',
    'ProviderRegisterError', 'Repository', 'ServiceProvider', 'Str', 'app', 'collect', 'config', 'currentContainer', 'env', 'facade', 'inject',
    'now', 'retry', 'tap', 'value',
  ])
})

test('contracts subpath re-exports tokens', () => {
  expect(contracts.HttpKernel.description).toBe('Http.Kernel')
  expect(typeof contracts.token).toBe('function')
})
