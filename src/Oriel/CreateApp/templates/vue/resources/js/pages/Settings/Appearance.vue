<script setup lang="ts">
import type { Appearance as Choice } from '@/appearance'
import AppearanceSwitch from '@/components/AppearanceSwitch.vue'
import HeadingSmall from '@/components/HeadingSmall.vue'
import { useAppearance } from '@/composables/useAppearance'
import AppLayout from '@/layouts/AppLayout.vue'
import SettingsLayout from '@/layouts/SettingsLayout.vue'

const previews: { value: Choice; label: string; swatchClass: string }[] = [
  { value: 'light', label: 'Light', swatchClass: 'preview-swatch preview-light' },
  { value: 'dark', label: 'Dark', swatchClass: 'preview-swatch preview-dark' },
  { value: 'system', label: 'System', swatchClass: 'preview-swatch preview-system' },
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
              <span :class="preview.swatchClass" />{{ preview.label }}
            </button>
          </div>
        </div>
      </section>
    </SettingsLayout>
  </AppLayout>
</template>
