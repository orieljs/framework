import { InteractsWithConsole } from './Concerns/InteractsWithConsole'

/**
 * Laravel's TestCase. Extend it in tests/TestCase.ts (override createApplication() and set `static hooks`),
 * then in each file: `const t = TestCase.boot()`, or `TestCase.boot({ uses: [RefreshDatabase] })`.
 */
export abstract class TestCase extends InteractsWithConsole {}
