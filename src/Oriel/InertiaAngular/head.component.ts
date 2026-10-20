import { ChangeDetectionStrategy, Component, DestroyRef, effect, ElementRef, inject, InjectionToken, input, type OnInit } from '@angular/core'
import type { HeadManager } from '@inertiajs/core'

/** The head manager of the running app (core's createHeadManager), made the first time a Head needs it. */
export const INERTIA_HEAD = new InjectionToken<HeadManager>('@orieljs/inertia-angular head')

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** One tag as the head manager wants it: marked `data-inertia` (its `head-key`, or empty). */
function markTag(element: Element): string {
  const copy = element.cloneNode(true) as Element
  const key = copy.getAttribute('head-key')
  copy.removeAttribute('head-key')
  // Angular's own attributes (_ngcontent-…, ng-reflect-…) stay out of the document head.
  for (const { name } of Array.from(copy.attributes)) if (name.startsWith('_ng') || name.startsWith('ng-')) copy.removeAttribute(name)
  if (key !== null) copy.setAttribute('data-inertia', key)
  else if (!copy.hasAttribute('data-inertia')) copy.setAttribute('data-inertia', '')
  return copy.outerHTML
}

/**
 * Sets the document title (through createInertiaApp's `title` callback) and the page's head tags, as Inertia's Head
 * does: `<o-head title="Posts"><meta name="description" content="…" head-key="description" /></o-head>`. A tag with a
 * `head-key` replaces the tag with that key from a layout. The tags are copied into <head> and kept up to date (their
 * attribute bindings included); the next page's Head replaces them, and they go when the page does.
 */
@Component({
  selector: 'o-head',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { hidden: '' },
  template: '<ng-content />',
})
export class Head implements OnInit {
  /** The page title. */
  readonly title = input<string>()

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
  private readonly provider = inject(INERTIA_HEAD).createProvider()
  private readonly destroyRef = inject(DestroyRef)

  constructor() {
    effect(() => this.commit())
    this.destroyRef.onDestroy(() => this.provider.disconnect())
  }

  ngOnInit(): void {
    // The projected tags' bindings change their attributes: every change goes to the head manager.
    const observer = new MutationObserver(() => this.commit())
    observer.observe(this.host, { subtree: true, childList: true, attributes: true, characterData: true })
    this.destroyRef.onDestroy(() => observer.disconnect())
  }

  private commit(): void {
    const title = this.title()
    this.provider.update([...(title === undefined ? [] : [`<title data-inertia="">${escapeHtml(title)}</title>`]), ...Array.from(this.host.children, markTag)])
  }
}
