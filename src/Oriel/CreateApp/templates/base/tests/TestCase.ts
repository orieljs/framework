import { TestCase as BaseTestCase } from '@orieljs/framework/testing'
import type { Application } from '@orieljs/framework'
import { afterEach, beforeEach } from 'vitest'
import { createApplication } from '../bootstrap/app'

/** Every feature test extends this: a fresh application per test, in the testing environment. */
export class TestCase extends BaseTestCase {
  static override hooks = { beforeEach, afterEach }

  override createApplication(): Promise<Application> {
    return createApplication()
  }
}
