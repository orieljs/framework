import { Component, input } from '@angular/core'

export type IconName =
  | 'dashboard'
  | 'settings'
  | 'docs'
  | 'repository'
  | 'menu'
  | 'chevron'
  | 'user'
  | 'logout'
  | 'sun'
  | 'moon'
  | 'monitor'
  | 'check'
  | 'external'

/**
 * A line icon (24 × 24, currentColor) on an <svg>: `<svg icon="sun"></svg>`. Hidden from screen readers: its button
 * or link carries the name. The shapes are in the template, as Angular doesn't render SVG set through innerHTML.
 */
@Component({
  selector: 'svg[icon]',
  host: {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  },
  template: `
    @switch (icon()) {
      @case ('dashboard') {
        <svg:rect x="3" y="3" width="7" height="7" rx="2" />
        <svg:rect x="14" y="3" width="7" height="7" rx="2" />
        <svg:rect x="3" y="14" width="7" height="7" rx="2" />
        <svg:rect x="14" y="14" width="7" height="7" rx="2" />
      }
      @case ('settings') {
        <svg:circle cx="12" cy="12" r="3" />
        <svg:path
          d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z"
        />
      }
      @case ('docs') {
        <svg:path d="M4 4h11l5 5v11H4z" />
        <svg:path d="M14 4v6h6" />
      }
      @case ('repository') {
        <svg:circle cx="6" cy="6" r="2.5" />
        <svg:circle cx="6" cy="18" r="2.5" />
        <svg:circle cx="18" cy="8" r="2.5" />
        <svg:path d="M6 8.5v7M18 10.5c0 4-6 3-11 5.5" />
      }
      @case ('menu') {
        <svg:path d="M4 7h16M4 12h16M4 17h16" />
      }
      @case ('chevron') {
        <svg:path d="M6 9l6 6 6-6" />
      }
      @case ('user') {
        <svg:circle cx="12" cy="8" r="4" />
        <svg:path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
      }
      @case ('logout') {
        <svg:path d="M10 17l-5-5 5-5M5 12h12M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
      }
      @case ('sun') {
        <svg:circle cx="12" cy="12" r="4" />
        <svg:path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      }
      @case ('moon') {
        <svg:path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
      }
      @case ('monitor') {
        <svg:rect x="3" y="4" width="18" height="12" rx="2" />
        <svg:path d="M8 20h8M12 16v4" />
      }
      @case ('check') {
        <svg:path d="M5 12l5 5 9-10" />
      }
      @case ('external') {
        <svg:path d="M7 17 17 7M9 7h8v8" />
      }
    }
  `,
})
export class Icon {
  readonly icon = input.required<IconName>()
}
