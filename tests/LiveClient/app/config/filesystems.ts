import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Uploads land outside the repository; the upload tests empty this directory. */
export const UPLOAD_ROOT = join(tmpdir(), 'oriel-live-client-uploads')

export default { default: 'local', disks: { local: { driver: 'local', root: UPLOAD_ROOT } } }
