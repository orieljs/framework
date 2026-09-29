import type { BuiltinRule } from '../parse'
import { isUploadedFileLike } from '../parse'

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'bmp', 'gif', 'svg', 'webp'])

export const fileRules: Record<string, BuiltinRule> = {
  file: { validate: (ctx) => isUploadedFileLike(ctx.value), messageKey: () => 'file' },
  image: {
    validate: (ctx) => {
      if (!isUploadedFileLike(ctx.value)) return false
      if (ctx.value.mimeType.startsWith('image/')) return true
      return IMAGE_EXTENSIONS.has(ctx.value.extension().toLowerCase())
    },
    messageKey: () => 'image',
  },
  mimes: {
    validate: (ctx) => {
      if (!isUploadedFileLike(ctx.value)) return false
      const allowed = ctx.parameters.map((p) => p.toLowerCase())
      return allowed.includes(ctx.value.extension().toLowerCase())
    },
    messageKey: () => 'mimes',
    replacements: (ctx) => ({ values: ctx.parameters.join(', ') }),
  },
}
