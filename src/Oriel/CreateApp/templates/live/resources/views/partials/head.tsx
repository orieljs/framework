import { config, vite } from '@orieljs/framework'
import AppearanceScript from './appearance'

/**
 * The <head> of every page: the System appearance's script, the title ("<page> – <app name>"), the icon, then the
 * stylesheet and the Live runtime (Vite). The layouts put appearanceClass() on <html>.
 */
export default function Head({ title }: { title?: string }) {
  const appName = String(config('app.name', 'Oriel'))

  return (
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <AppearanceScript />
      <title>{title ? `${title} – ${appName}` : appName}</title>
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      {vite(['resources/css/app.css', 'resources/js/app.ts'])}
    </head>
  )
}
