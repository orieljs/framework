<script setup lang="ts">
import type { Appearance } from '@/appearance'
import Icon, { type IconName } from '@/components/Icon.vue'
import { useAppearance } from '@/composables/useAppearance'

// The Light / Dark / System switch: icons in the top bar (named "Light theme", ...), words on Settings → Appearance.
// The current choice is the pressed button.
defineProps<{ icons?: boolean }>()

const choices: { value: Appearance; label: string; icon: IconName }[] = [
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
  { value: 'system', label: 'System', icon: 'monitor' },
]

const { appearance, setAppearance } = useAppearance()
</script>

<template>
  <div :class="icons ? 'seg seg-icons' : 'seg'" role="group" :aria-label="icons ? 'Theme' : 'Appearance'">
    <button
      v-for="choice in choices"
      :key="choice.value"
      type="button"
      :aria-pressed="appearance === choice.value"
      :aria-label="icons ? `${choice.label} theme` : undefined"
      :title="icons ? choice.label : undefined"
      @click="setAppearance(choice.value)"
    >
      <Icon v-if="icons" :name="choice.icon" />
      <template v-else>{{ choice.label }}</template>
    </button>
  </div>
</template>
