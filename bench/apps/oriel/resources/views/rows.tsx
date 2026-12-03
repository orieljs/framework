import type { Item } from '../../app/Models/Item'

export default function Rows({ items }: { items: Item[] }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>Rows</title>
      </head>
      <body>
        <ul>
          {items.map((item) => (
            <li>
              {item.name}: {item.price}
            </li>
          ))}
        </ul>
      </body>
    </html>
  )
}
