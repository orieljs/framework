<script lang="ts">
  import { page, type PageProps } from '@orieljs/inertia-svelte'
  import { onMount } from 'svelte'
  import { setTestsRun, testsRun } from '@/checklist'
  import CopyButton from '@/components/CopyButton.svelte'
  import Icon from '@/components/Icon.svelte'
  import AppLayout from '@/layouts/AppLayout.svelte'
  import { firstName } from '@/names'

  let { gettingStarted }: PageProps<'Dashboard'> = $props()

  // The manual tick lives in the browser: unticked on the server and until the page has loaded.
  let ticked = $state(false)
  onMount(() => {
    ticked = testsRun()
  })

  const steps = $derived(gettingStarted?.steps.map((step) => (step.key === 'tests' ? { ...step, done: ticked } : step)) ?? [])
  const done = $derived(steps.filter((step) => step.done).length)

  function tick(value: boolean) {
    setTestsRun(value)
    ticked = value
  }
</script>

<AppLayout title="Dashboard">
  <div class="flex flex-wrap items-end justify-between gap-4">
    <div class="grid gap-1">
      <h1 class="title">Welcome back, {firstName(page.props.auth.user?.name ?? '')}</h1>
      {#if gettingStarted}
        <p class="description">{done} of {steps.length} steps done. Each one ticks itself off.</p>
      {/if}
    </div>
    {#if gettingStarted}
      <a class="btn btn-quiet" href="https://github.com/orieljs/framework#readme">Read the docs<Icon name="external" /></a>
    {/if}
  </div>

  {#if gettingStarted}
    <div class="grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
      <section class="card p-0 pb-1.5" aria-labelledby="getting-started">
        <div class="flex items-center justify-between gap-4 px-[22px] pt-4 pb-3">
          <h2 id="getting-started" class="section-title">Get started</h2>
          <progress class="progress" max={steps.length} value={done} aria-labelledby="getting-started"></progress>
        </div>
        <ol>
          {#each steps as step (step.key)}
            <li class="step" data-done={step.done ? '' : undefined}>
              {#if step.key === 'tests'}
                <input id="step-tests" type="checkbox" class="check" checked={step.done} onchange={(event) => tick(event.currentTarget.checked)} />
              {:else}
                <span class="check" aria-hidden="true"><Icon name="check" /></span>
              {/if}
              <div>
                {#if step.key === 'tests'}
                  <label for="step-tests" class="step-title">{step.title}</label>
                {:else}
                  <span class="step-title">{step.title}{#if step.done}<span class="sr-only">{' (done)'}</span>{/if}</span>
                {/if}
                {#if step.description}
                  <span class="step-text">{step.description}</span>
                {/if}
              </div>
              {#if step.command}
                <CopyButton command={step.command} />
              {/if}
            </li>
          {/each}
        </ol>
      </section>

      <section class="card" aria-labelledby="your-app">
        <h2 id="your-app" class="section-title mb-2">Your app</h2>
        <dl class="facts">
          <div>
            <dt>Environment</dt>
            <dd>{gettingStarted.app.environment}</dd>
          </div>
          <div>
            <dt>Oriel</dt>
            <dd>{gettingStarted.app.oriel}</dd>
          </div>
          <div>
            <dt>Runtime</dt>
            <dd>{gettingStarted.app.runtime}</dd>
          </div>
          <div>
            <dt>Database</dt>
            <dd>{gettingStarted.app.database}</dd>
          </div>
          <div>
            <dt>Queue</dt>
            <dd>{gettingStarted.app.queue}</dd>
          </div>
          <div>
            <dt>Mail</dt>
            <dd>{gettingStarted.app.mail}</dd>
          </div>
          {#if gettingStarted.app.health}
            <div>
              <dt>Health</dt>
              <dd>
                {#if gettingStarted.app.health.healthy}
                  <span class="healthy">{gettingStarted.app.health.path} is healthy</span>
                {:else}
                  <span class="text-danger">{gettingStarted.app.health.path} reports a problem</span>
                {/if}
              </dd>
            </div>
          {/if}
        </dl>
      </section>
    </div>
  {:else}
    <section class="card">
      <p class="text-body">You're logged in!</p>
    </section>
  {/if}
</AppLayout>
