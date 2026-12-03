export default function Page({ visits }: { visits: number }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>Page</title>
      </head>
      <body>
        <h1>Benchmark</h1>
        <p>Visits: {visits}</p>
      </body>
    </html>
  )
}
