<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'

// A command with a Copy button: it copies the command and says "Copied" for two seconds. Where the
// browser offers no clipboard (plain http) or refuses the write, it stays on "Copy".
const props = defineProps<{ command: string }>()

const copied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

const copy = () => {
  void navigator.clipboard?.writeText(props.command).then(
    () => {
      copied.value = true
      clearTimeout(timer)
      timer = setTimeout(() => (copied.value = false), 2000)
    },
    () => {},
  )
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <button type="button" class="copy" @click="copy">
    <code>{{ command }}</code>
    <span class="copy-label">{{ copied ? 'Copied' : 'Copy' }}</span>
  </button>
</template>
