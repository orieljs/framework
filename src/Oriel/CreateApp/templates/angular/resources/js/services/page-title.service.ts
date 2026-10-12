import { inject, Injectable, signal } from '@angular/core'
import { Title } from '@angular/platform-browser'

/**
 * The current page's title. Each page sets it in its constructor: it becomes the document's title (through Angular's
 * Title, which createInertiaApp formats) and AppLayout's breadcrumb, which stays mounted between visits.
 */
@Injectable({ providedIn: 'root' })
export class PageTitleService {
  private readonly title = inject(Title)
  private readonly current = signal('')
  readonly value = this.current.asReadonly()

  set(title: string): void {
    this.current.set(title)
    this.title.setTitle(title)
  }
}
