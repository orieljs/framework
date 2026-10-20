import { Component, Live } from '@orieljs/live'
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
