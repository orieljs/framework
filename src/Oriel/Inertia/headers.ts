/** The Inertia protocol headers (inertia-laravel's Support\Header). */
export const Header = {
  INERTIA: 'X-Inertia',
  ERROR_BAG: 'X-Inertia-Error-Bag',
  LOCATION: 'X-Inertia-Location',
  REDIRECT: 'X-Inertia-Redirect',
  VERSION: 'X-Inertia-Version',
  PARTIAL_COMPONENT: 'X-Inertia-Partial-Component',
  PARTIAL_ONLY: 'X-Inertia-Partial-Data',
  PARTIAL_EXCEPT: 'X-Inertia-Partial-Except',
  RESET: 'X-Inertia-Reset',
  INFINITE_SCROLL_MERGE_INTENT: 'X-Inertia-Infinite-Scroll-Merge-Intent',
  EXCEPT_ONCE_PROPS: 'X-Inertia-Except-Once-Props',
} as const

/** 'a,b,,c' → ['a', 'b', 'c']; empty or missing → undefined ("not given"), like PropsResolver::parseHeader. */
export function parseList(value: string | undefined): string[] | undefined {
  const items = (value ?? '').split(',').filter((item) => item !== '')
  return items.length === 0 ? undefined : items
}
