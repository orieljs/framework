/**
 * The element's class props. Solid's server rendering of a spread `class` appends a space ("nav-link "), so a class
 * on its own is set as the attribute; with a classList, both are spread as given.
 */
export function classProps(classes: { class?: unknown; classList?: unknown }): object {
  if ('classList' in classes) return classes
  return {
    get 'attr:class'() {
      return classes.class
    },
  }
}
