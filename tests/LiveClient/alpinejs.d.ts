// alpinejs ships no types and @types/alpinejs is not a pinned dependency: only what the compatibility test uses.
declare module 'alpinejs' {
  const Alpine: {
    start(): void
    cloneNode(from: Element, to: Element): void
  }
  export default Alpine
}
