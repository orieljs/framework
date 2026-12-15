// The `oriel` entry beside this file, saying so when it calls process.exit().
const exit = process.exit
process.exit = ((status?: number) => {
  console.log(`process.exit(${status})`)
  return exit(status)
}) as typeof exit

await import('./oriel.ts')

export {}
