import type { Renderable } from '@orieljs/framework'

/** An inline link (Forgot password?, Sign up, Log in), followed with o:navigate. */
export default function TextLink({ href, class: extra, children }: { href: string; class?: string; children?: Renderable }) {
  return (
    <a href={href} class={['link', extra]} o:navigate>
      {children}
    </a>
  )
}
