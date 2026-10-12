<script lang="ts">
  import { isCurrentRoute, Link, page, route } from '@orieljs/inertia-svelte'
  import type { Snippet } from 'svelte'
  import Brand from '@/components/Brand.svelte'

  // The guest pages: the sky, the brand with Log in and Register (except the page's own), then the glass card with the
  // page's heading and description, the status region and the form. status is the page's message ("A reset link will
  // be sent ..."), in a region that is always there, so it is announced when an update brings it.
  let { title, description, status, children }: { title: string; description: string; status?: string; children: Snippet } = $props()
</script>

<div class="sky">
  <header class="sky-header">
    <Brand href="/" />
    {#if page.props.auth.user === null}
      <nav aria-label="Guest" class="flex items-center gap-2.5">
        {#if !isCurrentRoute('login')}
          <Link class="btn btn-ghost" href={route('login')}>Log in</Link>
        {/if}
        {#if !isCurrentRoute('register')}
          <Link class="btn btn-sm" href={route('register')}>Register</Link>
        {/if}
      </nav>
    {/if}
  </header>
  <main class="mx-auto grid w-full max-w-[460px] flex-1 content-center px-5 pt-4 pb-16">
    <div class="glass grid gap-8">
      <div class="grid gap-2">
        <h1 class="text-heading font-semibold">{title}</h1>
        <p class="description">{description}</p>
      </div>
      <p role="status" class="status">{status ?? ''}</p>
      {@render children()}
    </div>
  </main>
</div>
