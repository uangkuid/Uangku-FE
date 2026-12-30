<script setup lang="ts">
import OraButton from '@/core/designsystem/button/OraButton.vue'
import { PIN_LENGTH } from '@/features/auth/domain/model/Pin'
import OtpField from './OtpField.vue'

defineProps<{
  /** The message for a code that was not taken. */
  error?: string
  /** Shorthand for the usual message of a wrong one. */
  wrongCode?: boolean
  busy: boolean
  sending: boolean
  resent: boolean
}>()

const emit = defineEmits<{ resend: [] }>()

const code = defineModel<string>({ required: true })
</script>

<!-- The emailed code that confirms a change to the account, with a way to have another one sent. -->
<template>
  <OtpField
    v-model="code"
    :length="PIN_LENGTH"
    :error="error || (wrongCode ? 'That code isn\'t right. Check your email and try again.' : '')"
  >
    <template #label>Verification code</template>
  </OtpField>
  <div class="flex flex-col items-start gap-1">
    <OraButton variant="text" :disabled="busy" @click="emit('resend')">
      {{ sending ? 'Sending code…' : 'Resend code' }}
    </OraButton>
    <p role="status" class="text-body-medium text-on-surface-variant">
      {{ resent ? 'A new code is on its way.' : '' }}
    </p>
  </div>
</template>
