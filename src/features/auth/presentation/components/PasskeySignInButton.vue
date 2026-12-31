<script setup lang="ts">
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraBusyStatus from '@/core/designsystem/busy-status/OraBusyStatus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import IconPasskey from '@/core/designsystem/icons/IconPasskey.vue'

defineProps<{
  stage: 'idle' | 'waiting' | 'opening'
  disabled?: boolean
  /** Why the last try failed. */
  failure: string
}>()

defineEmits<{ use: [] }>()
</script>

<!-- "Sign in with passkey" and what follows it, on the screens that sign in from scratch. -->
<template>
  <OraBusyStatus v-if="stage !== 'idle'">
    {{ stage === 'waiting' ? 'Waiting for your passkey…' : 'Unlocking your data…' }}
  </OraBusyStatus>
  <OraButton v-else variant="outlined" size="m" :disabled="disabled" @click="$emit('use')">
    <IconPasskey />
    Sign in with passkey
  </OraButton>
  <OraBanner v-if="failure" tone="error" role="alert">{{ failure }}</OraBanner>
</template>
