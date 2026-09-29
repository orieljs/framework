export default function Home({ name }: { name: string }) {
  return (
    <html lang="en">
      <head>
        <title>{name}</title>
      </head>
      <body>
        <h1>Welcome to {name}</h1>
      </body>
    </html>
  )
}
