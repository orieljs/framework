import { qrSvg } from '@orieljs/auth'
import { expect, test } from 'vitest'

test('a QR code as an SVG image, with nothing that runs', () => {
  const svg = qrSvg('otpauth://totp/Oriel:a%40b.c?secret=GEZDGNBV&issuer=Oriel')
  expect(svg.startsWith('<svg')).toBe(true)
  expect(svg).not.toContain('<script')
})
