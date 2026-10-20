import { Component } from '@orieljs/live'

/** Pages linked with o:navigate, each with body scripts that log to window.ran. */
export class ScriptsOne extends Component {
  static override layout = 'components.layouts.scripts'
  static override title = 'Scripts one'

  render() {
    return (
      <main>
        <h1 id="heading">Scripts one</h1>
        <a id="to-two" href="/browser/scripts/two" o:navigate>
          Two
        </a>
        <a id="to-three" href="/browser/scripts/three" o:navigate>
          Three
        </a>
        <a id="to-slow" href="/browser/scripts/slow" o:navigate>
          Slow
        </a>
        <a id="to-out" href="/browser/scripts/out" o:navigate>
          Out
        </a>
        <a id="to-deployed" href="/browser/scripts/deployed" o:navigate>
          Deployed
        </a>
        <script dangerouslySetInnerHTML={{ __html: "window.ran.push('one')" }} />
        <script data-navigate-once dangerouslySetInnerHTML={{ __html: "window.ran.push('once')" }} />
      </main>
    )
  }
}

export class ScriptsTwo extends Component {
  static override layout = 'components.layouts.scripts'
  static override title = 'Scripts two'
  clicks = 0

  click(): void {
    this.clicks++
  }

  render() {
    return (
      <main>
        <h1 id="heading">Scripts two</h1>
        <button id="click" type="button" o:click="click">
          Clicked {this.clicks}
        </button>
        <a id="to-one" href="/browser/scripts/one" o:navigate>
          One
        </a>
        <script dangerouslySetInnerHTML={{ __html: "window.ran.push('two:' + typeof window.headLoaded)" }} />
        <script data-navigate-once dangerouslySetInnerHTML={{ __html: "window.ran.push('once')" }} />
      </main>
    )
  }
}

export class ScriptsThree extends Component {
  static override layout = 'components.layouts.scripts'
  static override title = 'Scripts three'

  render() {
    return (
      <main>
        <h1 id="heading">Scripts three</h1>
        <script dangerouslySetInnerHTML={{ __html: "window.ran.push('three')" }} />
      </main>
    )
  }
}

export class ScriptsSlow extends Component {
  static override layout = 'components.layouts.scripts'
  static override title = 'Scripts slow'

  render() {
    return (
      <main>
        <h1 id="heading">Scripts slow</h1>
        <script dangerouslySetInnerHTML={{ __html: "window.ran.push('slow page')" }} />
      </main>
    )
  }
}

/** A page served after a deploy: its head names a new build of the client. */
export class ScriptsDeployed extends Component {
  static override layout = 'components.layouts.scripts'
  static override title = 'Scripts deployed'
  clicks = 0

  click(): void {
    this.clicks++
  }

  render() {
    return (
      <main>
        <h1 id="heading">Scripts deployed</h1>
        <button id="click" type="button" o:click="click">
          Clicked {this.clicks}
        </button>
      </main>
    )
  }
}

/** Pages whose heads track an asset (as vite()'s tags do): the second names a new build of it. */
export class ScriptsTrackedOne extends Component {
  static override layout = 'components.layouts.scripts'
  static override title = 'Scripts tracked one'

  render() {
    return (
      <main>
        <h1 id="heading">Scripts tracked one</h1>
        <a id="to-tracked-again" href="/browser/scripts/tracked-one" o:navigate>
          Again
        </a>
        <a id="to-tracked-two" href="/browser/scripts/tracked-two" o:navigate>
          Two
        </a>
      </main>
    )
  }
}

export class ScriptsTrackedTwo extends Component {
  static override layout = 'components.layouts.scripts'
  static override title = 'Scripts tracked two'

  render() {
    return (
      <main>
        <h1 id="heading">Scripts tracked two</h1>
      </main>
    )
  }
}
