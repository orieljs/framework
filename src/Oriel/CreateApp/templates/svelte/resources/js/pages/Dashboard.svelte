<script lang="ts">
  import AppHead from '@/components/AppHead.svelte'
  import AppLayout from '@/layouts/AppLayout.svelte'
</script>

<AppHead title="Dashboard" />

<AppLayout>
  <div class="grid gap-8">
    <h1 class="text-heading font-semibold">Dashboard</h1>
    <section class="card"><p class="text-ash">You're logged in!</p></section>
  </div>
</AppLayout>
