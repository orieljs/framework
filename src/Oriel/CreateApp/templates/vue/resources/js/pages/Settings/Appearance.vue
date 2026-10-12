<script setup lang="ts">
import type { Appearance as Choice } from '@/appearance'
import AppearanceSwitch from '@/components/AppearanceSwitch.vue'
import HeadingSmall from '@/components/HeadingSmall.vue'
import { useAppearance } from '@/composables/useAppearance'
import AppLayout from '@/layouts/AppLayout.vue'
import SettingsLayout from '@/layouts/SettingsLayout.vue'

const previews: { value: Choice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
]

const { appearance, setAppearance } = useAppearance()
</script>

<template>
  <AppLayout title="Appearance settings">
    <SettingsLayout>
      <section class="card section">
        <HeadingSmall title="Appearance settings" description="Update your account's appearance settings" />

        <div class="form">
          <AppearanceSwitch />
          <!-- The switch above is the control; the previews repeat it for the mouse. -->
          <div class="previews" aria-hidden="true">
            <button
              v-for="preview in previews"
              :key="preview.value"
              type="button"
              tabindex="-1"
              class="preview"
              :data-current="appearance === preview.value ? '' : undefined"
              @click="setAppearance(preview.value)"
            >
              <span :class="`preview-swatch preview-${preview.value}`" />{{ preview.label }}
            </button>
          </div>
        </div>
      </section>
    </SettingsLayout>
  </AppLayout>
</template>
