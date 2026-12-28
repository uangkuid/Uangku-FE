<script setup lang="ts">
import { computed } from 'vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { PIN_LENGTH } from '@/features/auth/domain/model/Pin'
import { useTurnOffPin } from '@/features/auth/presentation/composables/useTurnOffPin'
import AccountStepsSheet from './AccountStepsSheet.vue'
import EmailedCodeField from './EmailedCodeField.vue'
import OtpField from './OtpField.vue'

const emit = defineEmits<{ close: []; done: [] }>()

const session = useSessionStore()
const {
  step,
  pin,
  pinFailure,
  code,
  sent,
  sending,
  turningOff,
  resent,
  wrongCode,
  failure,
  busy,
  canContinue,
  next,
  back,
  resend,
} = useTurnOffPin(() => emit('done'))

const email = computed(() => sent.value?.email ?? session.user?.email)
const action = computed(() => {
  if (turningOff.value) return 'Turning off…'
  if (step.value === 2) return 'Turn off PIN'
  return sending.value ? 'Sending code…' : 'Continue'
})
</script>

<!--
  Turn off PIN, a sheet stacked over My Account, opened by its Require PIN switch while the PIN is
  on: the current PIN, then the emailed code.
-->
<template>
  <AccountStepsSheet
    title="Turn off PIN"
    :step="step"
    :total="2"
    :action="action"
    :busy="busy"
    :held="turningOff"
    :can-continue="canContinue"
    @close="emit('close')"
    @back="back"
    @submit="next"
  >
    <template v-if="step === 1">
      <p class="text-body-medium text-on-surface-variant">
        Enter your current PIN. Once it's off, no device can unlock Orata with it.
      </p>
      <OtpField key="pin" v-model="pin" :length="PIN_LENGTH" :error="pinFailure" mask>
        <template #label>Current PIN</template>
      </OtpField>
    </template>

    <template v-else>
      <p class="text-body-medium text-on-surface-variant">
        We've sent a 6-digit code to {{ email }}. Enter it to turn off your PIN. The code works for
        5 minutes.
      </p>
      <EmailedCodeField
        v-model="code"
        :wrong-code="wrongCode"
        :busy="busy"
        :sending="sending"
        :resent="resent"
        @resend="resend"
      />
    </template>

    <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>
  </AccountStepsSheet>
</template>
