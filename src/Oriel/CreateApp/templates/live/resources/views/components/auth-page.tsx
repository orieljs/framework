import type { Renderable } from '@orieljs/framework'

/** An auth page's column: its heading and description, then its content. The root element of the auth components. */
export default function AuthPage({ title, description, children }: { title: string; description: string; children?: Renderable }) {
  return (
    <main class="mx-auto grid w-full max-w-md gap-8 px-5 py-20">
      <div class="grid gap-2">
        <h1 class="text-heading font-semibold">{title}</h1>
        <p class="text-dim">{description}</p>
      </div>
      {children}
    </main>
  )
}
