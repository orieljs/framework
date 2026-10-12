/**
 * The dashboard's one manual tick: whether "Run the tests" is done, which the app can't see. The browser keeps it
 * (localStorage), so it reads as not done during server rendering and until the page has loaded.
 */
const KEY = 'getting-started:tests'

export function testsRun(): boolean {
  try {
    return localStorage.getItem(KEY) === 'done'
  } catch {
    return false
  }
}

export function setTestsRun(done: boolean): void {
  try {
    if (done) localStorage.setItem(KEY, 'done')
    else localStorage.removeItem(KEY)
  } catch {
    // Storage can be off (a private window): the tick lasts until the page closes.
  }
}
