import { dirname, join } from 'node:path'

export default {
  // Absolute: the view finder resolves relative paths from the working directory.
  paths: [join(dirname(import.meta.dirname), 'resources/views')],
}
