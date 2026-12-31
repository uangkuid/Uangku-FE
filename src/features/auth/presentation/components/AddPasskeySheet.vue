<script setup lang="ts">
import { computed, ref, useId, useTemplateRef, watch } from 'vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraBusyStatus from '@/core/designsystem/busy-status/OraBusyStatus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import type { Passkey } from '../../domain/model/Passkey'
import { PIN_LENGTH } from '../../domain/model/Pin'
import { useAddPasskey } from '../composables/useAddPasskey'
import type { PasskeyCreationStage } from '../composables/usePasskeyCreation'
import { useRenamePasskey } from '../composables/useRenamePasskey'
import { addPasskeyFailure } from '../passkeyCopy'
import CredentialFields from './CredentialFields.vue'
import EmailedCodeField from './EmailedCodeField.vue'
import PasskeyNameField from './PasskeyNameField.vue'
import StepProgress from './StepProgress.vue'

const emit = defineEmits<{ added: [passkey: Passkey]; close: [] }>()

const session = useSessionStore()
const {
  stage,
  password,
  secretKey,
  needsSecretKey,
  passwordError,
  secretKeyError,
  code,
  sent,
  codeError,
  checking,
  sending,
  resent,
  verifying,
  failure,
  reason,
  added,
  busy,
  canContinue,
  canRetry,
  next,
  back,
  resend,
  retry,
  confirm,
} = useAddPasskey((passkey) => {
  rename.name.value = passkey.name
  emit('added', passkey)
})
const rename = useRenamePasskey(added, (passkey) => emit('added', passkey))
const { name, nameError, failure: renameFailure, saving: naming } = rename

const STEPS: Partial<Record<PasskeyCreationStage, number>> = {
  start: 1,
  code: 2,
  waiting: 3,
  saving: 3,
  confirm: 3,
}
const step = computed(() => STEPS[stage.value])
/** Asked once: the text must not change while a code is on its way. */
const email = computed(() => sent.value?.email ?? session.user?.email)
const failed = computed(() => reason.value && addPasskeyFailure(reason.value))
const isForm = computed(() => ['start', 'code', 'added'].includes(stage.value))
const action = computed(() => {
  if (stage.value === 'added') return naming.value ? 'Saving…' : 'Done'
  if (sending.value && stage.value === 'start') return 'Sending code…'
  return checking.value || verifying.value ? 'Checking…' : 'Continue'
})

const held = computed(() => stage.value === 'saving' || naming.value)
function close() {
  if (!held.value) emit('close')
}
async function submit() {
  if (stage.value !== 'added') await next()
  else if (await rename.save()) emit('close')
}

const formId = useId()
const body = useTemplateRef('body')
const secretKeyShown = ref(false)
// Each step's first field takes the focus, or the text where there is none.
watch(
  stage,
  () => {
    secretKeyShown.value = false
    ;(body.value?.querySelector('input') ?? body.value)?.focus({ preventScroll: true })
  },
  { flush: 'post' },
)
</script>

<!--
  `Popup — Add passkey`, stacked over the passkeys: the password, the emailed code, the system's own
  dialog, then a name. The passkey is saved before the name is asked for, so leaving there is safe.
-->
<template>
  <OraModalSheet title="Add passkey" overline="My Account · Passkeys" @close="close">
    <span
      aria-hidden="true"
      class="absolute top-1/2 left-2 -mt-5 h-10 w-1 rounded-full bg-outline-variant max-sm:hidden"
    ></span>

    <form
      :id="formId"
      ref="body"
      class="flex flex-col gap-4 px-7 pt-2 pb-6 outline-none"
      tabindex="-1"
      novalidate
      @submit.prevent="submit"
    >
      <StepProgress v-if="step" :current="step" :total="3" />

      <template v-if="stage === 'start'">
        <OraBanner v-if="failure" tone="error" role="alert">{{ failure }}</OraBanner>
        <p class="text-body-medium text-on-surface-variant">
          <template v-if="needsSecretKey">
            Enter your password and Secret Key, then we'll email you a code. You signed in with a
            passkey, which doesn't use your Secret Key.
          </template>
          <template v-else>
            Confirm it's you. Enter your password, then we'll email you a code.
          </template>
        </p>
        <CredentialFields
          v-model:password="password"
          v-model:secret-key="secretKey"
          label="Password"
          placeholder="Enter your password"
          :needs-secret-key="needsSecretKey"
          :password-error="passwordError"
          :secret-key-error="secretKeyError"
          data-autofocus
        />
      </template>

      <template v-else-if="stage === 'code'">
        <OraBanner v-if="failure" tone="error" role="alert">{{ failure }}</OraBanner>
        <p class="text-body-medium text-on-surface-variant">
          We've sent a {{ PIN_LENGTH }}-digit code to {{ email }}. It works for 5 minutes.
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

      <template v-else-if="stage === 'waiting' || stage === 'saving'">
        <p class="text-body-medium text-on-surface-variant">
          Follow the prompt from your device or password manager to save the passkey.
        </p>
        <OraBusyStatus>
          {{ stage === 'waiting' ? 'Waiting for your device…' : 'Saving your passkey…' }}
        </OraBusyStatus>
      </template>

      <template v-else-if="stage === 'confirm'">
        <OraBanner v-if="failed" tone="error" role="alert">{{ failed.message }}</OraBanner>
        <p class="text-body-medium text-on-surface-variant">
          One more step: use your new passkey once, so it can open your data.
        </p>
      </template>

      <template v-else-if="stage === 'failed' && failed">
        <OraBanner tone="error" role="alert">{{ failed.message }}</OraBanner>
        <p class="text-body-medium text-on-surface-variant">{{ failed.hint }}</p>
      </template>

      <template v-else>
        <p role="status" class="text-body-medium text-on-surface-variant">
          Passkey added. Give it a name you'll recognise later.
        </p>
        <PasskeyNameField v-model="name" :error="nameError" :readonly="naming" />
        <p v-if="renameFailure" role="alert" class="text-body-medium text-error">
          {{ renameFailure }}
        </p>
      </template>
    </form>

    <template #footer>
      <footer class="flex gap-3 bg-surface-container px-6 pt-4 pb-6 *:flex-1">
        <OraButton
          v-if="stage !== 'added'"
          variant="outlined"
          size="m"
          class="border-outline!"
          :disabled="busy || held"
          @click="stage === 'code' ? back() : close()"
        >
          <template v-if="stage === 'code'">Back</template>
          <template v-else-if="stage === 'failed' && !canRetry">Close</template>
          <template v-else>Cancel</template>
        </OraButton>
        <OraButton
          v-if="isForm"
          type="submit"
          size="m"
          :form="formId"
          :disabled="stage === 'added' ? naming || !!nameError : !canContinue"
          :aria-busy="busy || naming"
        >
          {{ action }}
        </OraButton>
        <OraButton v-else-if="stage === 'confirm'" size="m" @click="confirm">Use passkey</OraButton>
        <OraButton v-else-if="stage === 'failed' && canRetry" size="m" @click="retry">
          Try again
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
