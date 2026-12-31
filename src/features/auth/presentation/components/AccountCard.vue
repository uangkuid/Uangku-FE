<script setup lang="ts">
import { computed } from 'vue'
import OraAvatar from '@/core/designsystem/avatar/OraAvatar.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'

const { name } = defineProps<{
  name: string
  /** As it should be read: whole on a lock screen, masked once signed out. */
  email: string
  action: string
  /** The button's accessible name, which holds the visible `action`. */
  actionLabel: string
  disabled?: boolean
}>()

defineEmits<{ action: [] }>()

const initials = computed(
  () =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => Array.from(word)[0] ?? '')
      .join('')
      .toUpperCase() || '?',
)
</script>

<!-- The account this device remembers, in place of an email field (design: `Account Card`). -->
<template>
  <div
    class="flex items-center gap-3 rounded-corner-lg border border-outline-variant bg-surface-container-low py-3 pr-3 pl-4"
  >
    <OraAvatar :initials="initials" size="sm" class="size-12! rounded-corner-lg!" />
    <div class="flex min-w-0 flex-1 flex-col">
      <span class="truncate text-title-small">{{ name }}</span>
      <span class="truncate text-body-medium text-on-surface-variant">{{ email }}</span>
    </div>
    <OraButton
      variant="text"
      :aria-label="actionLabel"
      :disabled="disabled"
      @click="$emit('action')"
    >
      {{ action }}
    </OraButton>
  </div>
</template>
