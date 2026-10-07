import { Link } from '@orieljs/inertia-react'
import type { ComponentProps } from 'react'

/** An inline link inside text ("Sign up", "Forgot password?"): an Inertia visit, styled as .link. */
export default function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link className={className ? `link ${className}` : 'link'} {...props} />
}
