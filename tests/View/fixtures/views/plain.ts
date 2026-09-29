/** A view without JSX: a component may return a string (escaped) like any other child. */
export default function Plain({ text }: { text: string }): string {
  return `plain: ${text}`
}
