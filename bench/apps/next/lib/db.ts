import { Pool } from 'pg'

/** One pool for the process, at pg's defaults. */
export const pool = new Pool({ connectionString: process.env.DATABASE_URL })
