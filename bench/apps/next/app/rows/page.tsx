import { connection } from 'next/server'
import { Suspense } from 'react'
import { pool } from '@/lib/db'

async function List() {
  await connection()
  const { rows } = await pool.query<{ id: number; name: string; price: number }>('SELECT id, name, price FROM items ORDER BY id LIMIT 20')
  return (
    <ul>
      {rows.map((item) => (
        <li key={item.id}>{`${item.name}: ${item.price}`}</li>
      ))}
    </ul>
  )
}

export default function Rows() {
  return (
    <Suspense>
      <List />
    </Suspense>
  )
}
