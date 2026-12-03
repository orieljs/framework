import { connection } from 'next/server'
import { pool } from '@/lib/db'

/** `?id=` when given (the checks), else a random row. */
export async function GET(request: Request) {
  await connection()
  const id = Number(new URL(request.url).searchParams.get('id')) || 1 + Math.floor(Math.random() * 10_000)
  const { rows } = await pool.query('SELECT id, name, price FROM items WHERE id = $1', [id])
  return Response.json(rows[0])
}
