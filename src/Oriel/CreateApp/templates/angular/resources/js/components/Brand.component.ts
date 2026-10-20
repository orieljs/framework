import { Component } from '@angular/core'
import { usePage } from '@orieljs/inertia-angular'

/** The mark and the app's name, on the link it is put on: `<a brand [href]="…"></a>`. */
@Component({
  selector: 'a[brand]',
  host: { class: 'brand' },
  template: `<img src="/favicon.svg" alt="" width="24" height="26" />{{ page().props.name }}`,
})
export class Brand {
  protected readonly page = usePage()
}
