// The docs app's page types, as `oriel inertia:types` writes them from the controllers.
declare module '@orieljs/inertia-client' {
  interface Pages {
    'Posts/Index': { posts: { id: number; title: string; slug: string }[] }
    'Posts/Show': { post: { id: number; title: string; body: string } }
    'Posts/Create': Record<never, never>
  }
}

export {}
