// The JSX runtime is re-exported from the View entry (not the view/jsx-runtime subpath), so the bundled
// declarations share one set of element types with the framework's main entry.
export { Fragment, jsx, jsxs } from '@orieljs/view'
export type { HtmlAttributes, JSX } from '@orieljs/view'
