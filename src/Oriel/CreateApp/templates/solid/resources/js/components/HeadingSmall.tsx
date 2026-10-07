/** A settings section's heading and description. */
export default function HeadingSmall(props: { title: string; description: string }) {
  return (
    <div class="grid gap-2">
      <h2 class="text-subheading font-semibold">{props.title}</h2>
      <p class="text-dim">{props.description}</p>
    </div>
  )
}
