<script setup lang="ts">
import { computed, onMounted, onUnmounted, useId, useTemplateRef, watch } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import IconClose from '@/core/designsystem/icons/IconClose.vue'
import OraSheet from '@/core/designsystem/sheet/OraSheet.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { PIN_LENGTH, type PinEnableResult } from '@/features/auth/domain/model/Pin'
import { useSetPin } from '@/features/auth/presentation/composables/useSetPin'
import OtpField from './OtpField.vue'
import StepProgress from './StepProgress.vue'

const emit = defineEmits<{ close: []; done: [result: PinEnableResult] }>()

const session = useSessionStore()
const titleId = useId()
const formId = useId()
const root = useTemplateRef('root')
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

function close() {
  if (!turningOn.value) emit('close')
}

// Each step's field takes the focus, and it returns to the switch that opened the sheet on close,
// or to the sheet below once that switch is on and disabled.
const opener = document.activeElement as HTMLElement | null
const focusField = () => root.value?.querySelector('input')?.focus({ preventScroll: true })
onMounted(focusField)
watch(step, focusField, { flush: 'post' })
onUnmounted(() => {
  if (!opener?.isConnected) return
  const target = opener.matches(':disabled')
    ? opener.closest<HTMLElement>('[role="dialog"]')
    : opener
  target?.focus({ preventScroll: true })
})
</script>

<!--
  Set PIN, a sheet stacked over My Account, opened by its Require PIN switch: the PIN, the PIN again,
  then the emailed code. On a phone it is as tall as My Account's other sub sheets.
-->
<template>
  <div ref="root" class="fixed inset-0 z-50 overflow-clip" @keydown.esc.stop="close">
    <div
      aria-hidden="true"
      data-testid="scrim"
      class="absolute inset-0 bg-scrim opacity-8 [transition:opacity_var(--motion-slow-effects)] max-sm:opacity-32 starting:opacity-0 sheet-leaving:opacity-0"
      @click="close"
    ></div>

    <OraSheet
      :title-id="titleId"
      title="Set PIN"
      overline="My Account"
      tabindex="-1"
      class="w-[min(480px,calc(100%-32px))] outline-none [transition:translate_var(--motion-default-spatial),transform_var(--motion-default-spatial)] max-sm:h-[calc(100%-64px)] max-sm:max-h-[calc(100%-64px)]! max-sm:starting:translate-y-full max-sm:sheet-leaving:translate-y-full sm:starting:translate-x-[calc(100%+32px)] sm:sheet-leaving:translate-x-[calc(100%+32px)]"
      @dismiss="close"
    >
      <template #action>
        <OraIconButton
          label="Close"
          class="bg-surface-container-high text-on-surface!"
          :disabled="turningOn"
          @click="close"
        >
          <IconClose />
        </OraIconButton>
      </template>

      <form :id="formId" class="flex flex-col gap-4 px-7 pt-2 pb-6" @submit.prevent="next">
        <StepProgress :current="step" :total="3" />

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
            We've sent a 6-digit code to {{ email }}. Enter it to turn on your PIN. The code works
            for 5 minutes.
          </p>
          <OtpField
            key="code"
            v-model="code"
            :length="PIN_LENGTH"
            :error="wrongCode ? 'That code isn\'t right. Check your email and try again.' : ''"
          >
            <template #label>Verification code</template>
          </OtpField>
          <div class="flex flex-col items-start gap-1">
            <OraButton variant="text" :disabled="busy" @click="resend">
              {{ sending ? 'Sending code…' : 'Resend code' }}
            </OraButton>
            <p role="status" class="text-body-medium text-on-surface-variant">
              {{ resent ? 'A new code is on its way.' : '' }}
            </p>
          </div>
        </template>

        <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>
      </form>

      <template #footer>
        <footer class="flex gap-3 px-6 pt-4 pb-6 *:flex-1">
          <OraButton
            variant="outlined"
            size="m"
            class="border-outline!"
            :disabled="busy"
            @click="step === 1 ? close() : back()"
          >
            {{ step === 1 ? 'Cancel' : 'Back' }}
          </OraButton>
          <OraButton
            type="submit"
            size="m"
            :form="formId"
            :disabled="!canContinue"
            :aria-busy="busy"
          >
            {{ action }}
          </OraButton>
        </footer>
      </template>
    </OraSheet>
  </div>
</template>
