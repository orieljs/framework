<script setup lang="ts">
import { usePage } from '@orieljs/inertia-vue'
import { computed, onMounted, ref } from 'vue'
import { setTestsRun, testsRun } from '@/checklist'
import CopyButton from '@/components/CopyButton.vue'
import Icon from '@/components/Icon.vue'
import AppLayout from '@/layouts/AppLayout.vue'
import { firstName } from '@/names'

const page = usePage<'Dashboard'>()
const gettingStarted = computed(() => page.props.gettingStarted)

// The manual tick lives in the browser: unticked on the server and until the page has loaded.
const ticked = ref(false)
onMounted(() => {
  ticked.value = testsRun()
})

const steps = computed(() => gettingStarted.value?.steps.map((step) => (step.key === 'tests' ? { ...step, done: ticked.value } : step)) ?? [])
const done = computed(() => steps.value.filter((step) => step.done).length)

const tick = (value: boolean) => {
  setTestsRun(value)
  ticked.value = value
}
</script>

<template>
  <AppLayout title="Dashboard">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div class="grid gap-1">
        <h1 class="title">Welcome back, {{ firstName(page.props.auth.user?.name ?? '') }}</h1>
        <p v-if="gettingStarted" class="description">{{ done }} of {{ steps.length }} steps done. Each one ticks itself off.</p>
      </div>
      <a v-if="gettingStarted" class="btn btn-quiet" href="https://github.com/orieljs/framework#readme">Read the docs<Icon name="external" /></a>
    </div>

    <div v-if="gettingStarted" class="grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
      <section class="card p-0 pb-1.5" aria-labelledby="getting-started">
        <div class="flex items-center justify-between gap-4 px-[22px] pt-4 pb-3">
          <h2 id="getting-started" class="section-title">Get started</h2>
          <progress class="progress" :max="steps.length" :value="done" aria-labelledby="getting-started" />
        </div>
        <ol>
          <li v-for="step in steps" :key="step.key" class="step" :data-done="step.done ? '' : undefined">
            <input
              v-if="step.key === 'tests'"
              id="step-tests"
              type="checkbox"
              class="check"
              :checked="step.done"
              @change="tick(($event.target as HTMLInputElement).checked)"
            />
            <span v-else class="check" aria-hidden="true"><Icon name="check" /></span>
            <div>
              <label v-if="step.key === 'tests'" for="step-tests" class="step-title">{{ step.title }}</label>
              <span v-else class="step-title">{{ step.title }}<span v-if="step.done" class="sr-only"> (done)</span></span>
              <span v-if="step.description" class="step-text">{{ step.description }}</span>
            </div>
            <CopyButton v-if="step.command" :command="step.command" />
          </li>
        </ol>
      </section>

      <section class="card" aria-labelledby="your-app">
        <h2 id="your-app" class="section-title mb-2">Your app</h2>
        <dl class="facts">
          <div>
            <dt>Environment</dt>
            <dd>{{ gettingStarted.app.environment }}</dd>
          </div>
          <div>
            <dt>Oriel</dt>
            <dd>{{ gettingStarted.app.oriel }}</dd>
          </div>
          <div>
            <dt>Runtime</dt>
            <dd>{{ gettingStarted.app.runtime }}</dd>
          </div>
          <div>
            <dt>Database</dt>
            <dd>{{ gettingStarted.app.database }}</dd>
          </div>
          <div>
            <dt>Queue</dt>
            <dd>{{ gettingStarted.app.queue }}</dd>
          </div>
          <div>
            <dt>Mail</dt>
            <dd>{{ gettingStarted.app.mail }}</dd>
          </div>
          <div v-if="gettingStarted.app.health">
            <dt>Health</dt>
            <dd>
              <span v-if="gettingStarted.app.health.healthy" class="healthy">{{ gettingStarted.app.health.path }} is healthy</span>
              <span v-else class="text-danger">{{ gettingStarted.app.health.path }} reports a problem</span>
            </dd>
          </div>
        </dl>
      </section>
    </div>

    <section v-else class="card">
      <p class="text-body">You're logged in!</p>
    </section>
  </AppLayout>
</template>
