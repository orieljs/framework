/** A settings section's heading and description. */
export default function HeadingSmall(props: { title: string; description: string }) {
  return (
    <div class="grid content-start gap-1">
      <h2 class="section-title">{props.title}</h2>
      <p class="description">{props.description}</p>
    </div>
  )
}
