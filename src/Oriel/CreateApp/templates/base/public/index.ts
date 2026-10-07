import { serve } from '@orieljs/framework'
import { createApplication } from '../bootstrap/app'

// Production entry: `node --import tsx public/index.ts`, or `bun public/index.ts`.
await serve(await createApplication())
