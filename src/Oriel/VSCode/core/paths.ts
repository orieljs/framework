// Names from file paths, for what the files alone give (restricted mode, an app older than ide:info). Paths are
// relative to the folder the names start from (resources/views, app/Live), with `/` or `\` separators.

const EXTENSION = /\.(tsx|ts|jsx|js|mts|mjs)$/

/** A view's name: `posts/index.tsx` → `posts.index`. */
export function viewNameFromPath(relative: string): string {
  return relative.replace(EXTENSION, '').split(/[\\/]/).join('.')
}

/** A Live component's name, as Live's componentName() gives it: `Posts/CreatePost.tsx` → `posts.create-post`. */
export function liveNameFromPath(relative: string): string {
  return relative.replace(EXTENSION, '').split(/[\\/]/).map(kebab).join('.')
}

/** Oriel's Str.kebab(): words split at case changes and punctuation, lower-cased, joined by `-`. */
function kebab(value: string): string {
  return value
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z\d]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase())
    .join('-')
}
