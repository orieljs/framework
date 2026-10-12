import { Component } from '@angular/core'
import { usePage } from '@orieljs/inertia-angular'

/**
 * The mark and the app's name on a link: `<a brand href="/"></a>` (the welcome page), or to the dashboard once
 * signed in.
 */
@Component({
  selector: 'a[brand]',
  host: { class: 'brand' },
  template: `<img src="/favicon.svg" alt="" width="24" height="26" />{{ page().props.name }}`,
})
export class Brand {
  protected readonly page = usePage()
}
