<script setup lang="ts">
import { computed } from 'vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { PIN_LENGTH, type PinEnableResult } from '@/features/auth/domain/model/Pin'
import { useSetPin } from '@/features/auth/presentation/composables/useSetPin'
import AccountStepsSheet from './AccountStepsSheet.vue'
import EmailedCodeField from './EmailedCodeField.vue'
import OtpField from './OtpField.vue'

const emit = defineEmits<{ close: []; done: [result: PinEnableResult] }>()

const session = useSessionStore()
const {
  step,
  pin,
  confirmation,
  code,
  sent,
  sending,
  turningOn,
  resent,
  wrongCode,
  mismatch,
  failure,
  busy,
  canContinue,
  next,
  back,
  resend,
} = useSetPin((result) => emit('done', result))

const email = computed(() => sent.value?.email ?? session.user?.email)
const action = computed(() => {
  if (turningOn.value) return 'Turning on…'
  if (step.value === 3) return 'Turn on PIN'
  return sending.value && step.value === 2 ? 'Sending code…' : 'Continue'
})
</script>

<!--
  Set PIN, a sheet stacked over My Account, opened by its Require PIN switch: the PIN, the PIN again,
  then the emailed code.
-->
<template>
  <AccountStepsSheet
    title="Set PIN"
    :step="step"
    :total="3"
    :action="action"
    :busy="busy"
    :held="turningOn"
    :can-continue="canContinue"
    @close="emit('close')"
    @back="back"
    @submit="next"
  >
    <template v-if="step === 1">
      <p class="text-body-medium text-on-surface-variant">
        Choose a 6-digit PIN for your account. On a device that remembers your Secret Key, it
        unlocks Orata instead of your password.
      </p>
      <OtpField key="pin" v-model="pin" :length="PIN_LENGTH" mask>
        <template #label>New PIN</template>
      </OtpField>
    </template>

    <template v-else-if="step === 2">
      <p class="text-body-medium text-on-surface-variant">
        Enter the same 6 digits once more to confirm your PIN.
      </p>
      <OtpField
        key="confirmation"
        v-model="confirmation"
        :length="PIN_LENGTH"
        :error="mismatch ? 'The two PINs don\'t match. Enter it again.' : ''"
        mask
      >
        <template #label>Confirm PIN</template>
      </OtpField>
    </template>

    <template v-else>
      <p class="text-body-medium text-on-surface-variant">
        We've sent a 6-digit code to {{ email }}. Enter it to turn on your PIN. The code works for 5
        minutes.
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
