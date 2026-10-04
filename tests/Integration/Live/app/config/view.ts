import { dirname, join } from 'node:path'

export default { paths: [join(dirname(import.meta.dirname), 'resources/views')] }
