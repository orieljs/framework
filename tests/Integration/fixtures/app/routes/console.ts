import { Artisan } from '@orieljs/framework'
import type { CommandContext } from '@orieljs/framework/contracts'

const quotes = [
  'Simplicity is the ultimate sophistication. - Leonardo da Vinci',
  'Well begun is half done. - Aristotle',
  'Order and simplification are the first steps toward the mastery of a subject. - Thomas Mann',
]

Artisan.command('inspire', function (this: CommandContext) {
  this.comment(quotes[Math.floor(Math.random() * quotes.length)]!)
}).purpose('Display an inspiring quote')
