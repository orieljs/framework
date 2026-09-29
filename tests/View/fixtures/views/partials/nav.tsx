export default function Nav({ active }: { active?: string }) {
  return <nav>{active ?? 'home'}</nav>
}
