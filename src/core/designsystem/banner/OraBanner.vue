<script setup lang="ts">
type Tone = 'success' | 'info' | 'warning' | 'error' | 'neutral'

const { tone = 'info' } = defineProps<{ tone?: Tone }>()

const toneClasses: Record<Tone, string> = {
  success: 'bg-success-container text-on-success-container',
  info: 'bg-info-container text-on-info-container',
  warning: 'bg-warning-container text-on-warning-container',
  error: 'bg-error-container text-on-error-container',
  neutral: 'bg-surface-container-high text-on-surface',
}
</script>

<!--
  An inline status message, Orata's own (M3 has no banner). Pass `role="status"` or `role="alert"`
  when it should be announced. The `icon` slot leads it.
-->
<template>
  <div
    class="rounded-corner-lg-inc px-4.5 py-3.5 text-body-medium font-medium"
    :class="[toneClasses[tone], $slots.icon && 'flex gap-3']"
  >
    <span v-if="$slots.icon" class="flex-none [&>svg]:size-5"><slot name="icon" /></span>
    <div v-if="$slots.icon" class="min-w-0 flex-1"><slot /></div>
    <slot v-else />
  </div>
</template>
