import { renderSVG } from 'uqr'

/** A QR code of `text` as an SVG image (no script, safe to place in a page), for an authenticator app to scan. */
export function qrSvg(text: string): string {
  return renderSVG(text)
}
