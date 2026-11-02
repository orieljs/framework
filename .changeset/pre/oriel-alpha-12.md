---
"@orieljs/framework": patch
---

Class name scrambling finds the classes your scripts build.

**Fixed**

- Class name scrambling no longer loses a class the build couldn't see. A class value is followed back to its strings in the same file: through a list joined by hand (`[wide ? 'window-wide' : 'window', className].filter(Boolean).join(' ')`), a value standing alone in a template (`` `card ${on ? 'active' : ''}` ``), a className callback (`({ isActive }) => …`), a helper function, a table of classes (`sizes[size]`, `variants.primary`), React's `useMemo`, Vue's `computed()` and `ref()`, Svelte's `$derived` and `$state`, Solid's `createMemo()`, and a variable named like `buttonClass` or `classes`. Before, such a class kept its name in the script while the CSS renamed it, and lost its styles. What the build still can't follow is listed with the pieces: a value made by code it can't see into (a function from another file given strings), and a string elsewhere that reads like the CSS's class names. The client build lists them once; the SSR build no longer repeats the list, since Oriel renames the classes in the HTML the server sends. See "Classes the build can't rename" in https://orieljs.vercel.app/docs/vite.
