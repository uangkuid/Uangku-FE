<script setup lang="ts">
import { computed } from 'vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCheckbox from '@/core/designsystem/checkbox/OraCheckbox.vue'
import IconDownload from '@/core/designsystem/icons/IconDownload.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { PIN_LENGTH } from '@/features/auth/domain/model/Pin'
import { useChangeSecretKey } from '@/features/auth/presentation/composables/useChangeSecretKey'
import { useKitDownload } from '@/features/auth/presentation/composables/useKitDownload'
import AccountStepsSheet from './AccountStepsSheet.vue'
import CredentialFields from './CredentialFields.vue'
import EmailedCodeField from './EmailedCodeField.vue'
import SecretKeyField from './SecretKeyField.vue'

const emit = defineEmits<{ close: [] }>()

const session = useSessionStore()
const {
  step,
  password,
  secretKey,
  needsSecretKey,
  secretKeyError,
  newSecretKey,
  saved,
  code,
  sent,
  checking,
  sending,
  changing,
  resent,
  wrongPassword,
  wrongCode,
  failure,
  busy,
  canContinue,
  next,
  back,
  resend,
} = useChangeSecretKey()

// Signed out, the new key is nobody's to keep.
const {
  busy: downloading,
  failed: downloadFailed,
  download,
} = useKitDownload(() => (session.status === 'unlocked' ? newSecretKey.value : null))

const email = computed(() => sent.value?.email ?? session.user?.email)
const action = computed(() => {
  if (checking.value) return 'Checking…'
  if (changing.value) return 'Changing key…'
  if (step.value === 3) return 'Change Secret Key'
  return sending.value && step.value === 2 ? 'Sending code…' : 'Continue'
})
</script>

<!--
  Change Secret Key, a sheet stacked over My Account: the current password, the new key to save, then
  the emailed code. It ends every session, so the user signs in again afterwards. Closing it before
  that drops the new key, and the old one stays.
-->
<template>
  <AccountStepsSheet
    title="Change Secret Key"
    :step="step"
    :total="3"
    :action="action"
    :busy="busy"
    :held="changing"
    :can-continue="canContinue"
    @close="emit('close')"
    @back="back"
    @submit="next"
  >
    <template v-if="step === 1">
      <p class="text-body-medium text-on-surface-variant">
        You'll get a new Secret Key. Your password stays the same and your data is kept. Your
        current Secret Key and Emergency Kit will stop working.
      </p>
      <p v-if="needsSecretKey" class="text-body-medium text-on-surface-variant">
        Enter your current Secret Key too. You signed in with a passkey, which doesn't use it.
      </p>
      <CredentialFields
        v-model:password="password"
        v-model:secret-key="secretKey"
        label="Current password"
        placeholder="Enter your current password"
        :needs-secret-key="needsSecretKey"
        :password-error="
          !wrongPassword
            ? ''
            : needsSecretKey
              ? 'Current password or Secret Key is incorrect.'
              : 'Current password is incorrect.'
        "
        :secret-key-error="secretKeyError"
      />
    </template>

    <template v-else-if="step === 2">
      <p class="text-body-medium text-on-surface-variant">
        This is your new Secret Key. Save it before you continue. Orata does not store it, so we
        can't recover it for you.
      </p>
      <SecretKeyField key-name="new Secret Key" :secret-key="newSecretKey" />
      <OraButton
        variant="outlined"
        size="m"
        class="flex-none border-outline!"
        :disabled="downloading"
        :aria-busy="downloading"
        @click="download"
      >
        <IconDownload class="size-5!" />
        Download Emergency Kit
      </OraButton>
      <OraBanner v-if="downloadFailed" tone="error" role="alert">
        Couldn't make your Emergency Kit. Try again, and copy your new Secret Key somewhere safe.
      </OraBanner>
      <label class="-ml-2.5 flex items-start gap-1">
        <OraCheckbox v-model="saved" />
        <span class="flex flex-col pt-2.5">
          <span class="text-body-medium">I've saved my new Secret Key</span>
          <span class="text-body-small text-on-surface-variant">
            Keep your old Emergency Kit until the change is done.
          </span>
        </span>
      </label>
    </template>

    <template v-else>
      <p class="text-body-medium text-on-surface-variant">
        We've sent a {{ PIN_LENGTH }}-digit code to {{ email }}. It works for 5 minutes. Changing
        your Secret Key signs you out on every device.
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
