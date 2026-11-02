import { csrfToken } from '@orieljs/framework'
import { Component, Live } from '@orieljs/live'
import Counter from './Counter'
import { LazyReport } from './LazyPage'
import Uploads from './Uploads'

/** The uploads page in a page that loads the Live client, for the browser story. */
export class BrowserUploads extends Uploads {
  static override layout = 'components.layouts.browser'
}

/** A lazy report far below the fold, and one that loads with the page. */
export class BrowserLazy extends Component {
  static override layout = 'components.layouts.browser'

  render() {
    return (
      <main>
        <Live component={LazyReport} o:key="b" name="b" lazy="on-load" />
        <div id="spacer" style="height: 4000px" />
        <Live component={LazyReport} o:key="a" name="a" />
      </main>
    )
  }
}

/** What a cached page can't hold, the visitor's CSRF token: a lazy component brings it with its load. */
export class CachedToken extends Component {
  static override lazy = true
  token = ''

  mount(): void {
    this.token = csrfToken()
  }

  placeholder() {
    return <p id="token">…</p>
  }

  render() {
    return (
      <p id="token" data-token={this.token}>
        token
      </p>
    )
  }
}

/** A page cached without a session: a counter, and a lazy component that loads with the page. */
export class BrowserCached extends Component {
  static override layout = 'components.layouts.browser'

  render() {
    return (
      <main>
        <Live component={Counter} />
        <Live component={CachedToken} lazy="on-load" />
      </main>
    )
  }
}
