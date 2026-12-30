<script setup lang="ts">
import { computed, nextTick, onMounted, useId, useTemplateRef } from 'vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraBusyStatus from '@/core/designsystem/busy-status/OraBusyStatus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import type { Passkey } from '../../domain/model/Passkey'
import { PIN_LENGTH } from '../../domain/model/Pin'
import { useRemovePasskey } from '../composables/useRemovePasskey'
import EmailedCodeField from './EmailedCodeField.vue'

const props = defineProps<{ passkey: Passkey }>()

const emit = defineEmits<{ close: []; removed: [] }>()

const session = useSessionStore()
const {
  asked,
  code,
  sent,
  codeError,
  sending,
  resent,
  failure,
  notRemoved,
  removing,
  busy,
  canSubmit,
  send,
  resend,
  remove,
} = useRemovePasskey(props.passkey, () => emit('removed'))

const email = computed(() => sent.value?.email ?? session.user?.email)
const problem = computed(() => notRemoved.value || failure.value)
const action = computed(() => {
  if (removing.value) return 'Removing…'
  return notRemoved.value || !asked.value ? 'Try again' : 'Remove passkey'
})

const formId = useId()
const form = useTemplateRef('form')
async function start() {
  await send()
  await nextTick()
  form.value?.querySelector('input')?.focus({ preventScroll: true })
}
onMounted(start)

function close() {
  if (!removing.value) emit('close')
}
function submit() {
  if (asked.value) void remove()
  else if (!busy.value) void start()
}
</script>

<!-- `Popup — Remove passkey`: the emailed code, which is sent as the sheet opens. -->
<template>
  <OraModalSheet title="Remove passkey" overline="My Account · Passkeys" @close="close">
    <span
      aria-hidden="true"
      class="absolute top-1/2 left-2 -mt-5 h-10 w-1 rounded-full bg-outline-variant max-sm:hidden"
    ></span>

    <form
      :id="formId"
      ref="form"
      class="flex flex-col gap-4 px-7 pt-2 pb-6"
      novalidate
      @submit.prevent="submit"
    >
      <OraBanner v-if="problem" tone="error" role="alert">{{ problem }}</OraBanner>
      <template v-if="asked">
        <p class="text-body-medium text-on-surface-variant">
          We've sent a {{ PIN_LENGTH }}-digit code to {{ email }}. It works for 5 minutes. Enter it
          to remove {{ passkey.name }}.
        </p>
        <EmailedCodeField
          v-model="code"
          :error="codeError"
          :busy="busy"
          :sending="sending"
          :resent="resent"
          @resend="resend"
        />
      </template>
      <OraBusyStatus v-else-if="sending">Sending code…</OraBusyStatus>
      <p v-else class="text-body-medium text-on-surface-variant">
        {{ passkey.name }} is still on your account.
      </p>
    </form>

    <template #footer>
      <footer class="flex gap-3 bg-surface-container px-6 pt-4 pb-6 *:flex-1">
        <OraButton
          variant="outlined"
          size="m"
          class="border-outline!"
          :disabled="removing"
          @click="close"
        >
          Cancel
        </OraButton>
        <OraButton
          type="submit"
          size="m"
          :form="formId"
          class="not-disabled:bg-error! not-disabled:text-on-error!"
          :disabled="asked ? !canSubmit : sending"
          :aria-busy="busy"
        >
          {{ action }}
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
