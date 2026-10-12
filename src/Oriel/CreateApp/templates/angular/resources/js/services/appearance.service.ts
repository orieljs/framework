import { DestroyRef, inject, Injectable, signal } from '@angular/core'
import { getAppearance, onAppearanceChange, setAppearance, type Appearance } from '@/appearance'

/**
 * The Light / Dark / System setting as a signal, and its setter. Angular renders in the browser only, so it starts
 * from the stored choice itself, then follows every change, so all the switches on the page agree.
 */
@Injectable({ providedIn: 'root' })
export class AppearanceService {
  private readonly current = signal<Appearance>(getAppearance())
  readonly appearance = this.current.asReadonly()

  constructor() {
    inject(DestroyRef).onDestroy(onAppearanceChange((appearance) => this.current.set(appearance)))
  }

  /** Remembers the choice and applies it to the page. */
  set(appearance: Appearance): void {
    setAppearance(appearance)
  }
}
