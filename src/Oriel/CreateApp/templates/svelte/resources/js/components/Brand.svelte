<script lang="ts">
  import { page } from '@orieljs/inertia-svelte'

  // The mark and the app's name, as a link to href.
  let { href }: { href: string } = $props()
</script>

<a class="brand" {href}><img src="/favicon.svg" alt="" width="24" height="26" />{page.props.name}</a>
