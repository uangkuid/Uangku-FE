<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import IconEye from '@/core/designsystem/icons/IconEye.vue'
import IconPassword from '@/core/designsystem/icons/IconPassword.vue'
import IconPasswordCheck from '@/core/designsystem/icons/IconPasswordCheck.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { PIN_LENGTH } from '@/features/auth/domain/model/Pin'
import { useChangePassword } from '@/features/auth/presentation/composables/useChangePassword'
import AccountStepsSheet from './AccountStepsSheet.vue'
import CredentialFields from './CredentialFields.vue'
import EmailedCodeField from './EmailedCodeField.vue'
import PasswordStrength from './PasswordStrength.vue'

const emit = defineEmits<{ close: [] }>()

const session = useSessionStore()
const {
  step,
  current,
  secretKey,
  needsSecretKey,
  secretKeyError,
  password,
  confirmation,
  code,
  sent,
  checking,
  sending,
  changing,
  resent,
  wrongPassword,
  wrongCode,
  mismatch,
  failure,
  busy,
  canContinue,
  next,
  back,
  resend,
} = useChangePassword()

const showPassword = ref(false)
const showConfirmation = ref(false)
// A password that was shown is masked again once its step is left.
watch(step, () => {
  showPassword.value = false
  showConfirmation.value = false
})

const email = computed(() => sent.value?.email ?? session.user?.email)
const action = computed(() => {
  if (checking.value) return 'Checking…'
  if (changing.value) return 'Changing password…'
  if (step.value === 3) return 'Change password'
  return sending.value && step.value === 2 ? 'Sending code…' : 'Continue'
})
</script>

<!--
  Change Password, a sheet stacked over My Account: the current password, the new one twice, then the
  emailed code. It ends every session, so the user signs in again afterwards.
-->
<template>
  <AccountStepsSheet
    title="Change Password"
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
        <template v-if="needsSecretKey">
          Enter your current password and Secret Key first. You signed in with a passkey, which
          doesn't use your Secret Key.
        </template>
        <template v-else>Enter your current password first.</template>
      </p>
      <CredentialFields
        v-model:password="current"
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
        Choose a new password. Your Secret Key stays the same and your data is kept.
      </p>
      <div class="flex flex-col gap-2">
        <OraTextField
          id="new-password"
          key="new"
          v-model="password"
          label="New password"
          :type="showPassword ? 'text' : 'password'"
          autocomplete="new-password"
          placeholder="Create a strong password"
          required
        >
          <template #icon><IconPassword /></template>
          <template #trailing>
            <OraIconButton
              :label="showPassword ? 'Hide password' : 'Show password'"
              :selected="showPassword"
              @click="showPassword = !showPassword"
            >
              <IconEye :off="showPassword" />
            </OraIconButton>
          </template>
        </OraTextField>
        <PasswordStrength v-if="password" :password="password" />
      </div>
      <OraTextField
        id="confirm-password"
        key="confirmation"
        v-model="confirmation"
        label="Confirm new password"
        :type="showConfirmation ? 'text' : 'password'"
        autocomplete="new-password"
        placeholder="Enter it again"
        required
        :error="mismatch ? 'Passwords don\'t match.' : ''"
      >
        <template #icon><IconPasswordCheck /></template>
        <template #trailing>
          <OraIconButton
            :label="showConfirmation ? 'Hide confirmation' : 'Show confirmation'"
            :selected="showConfirmation"
            @click="showConfirmation = !showConfirmation"
          >
            <IconEye :off="showConfirmation" />
          </OraIconButton>
        </template>
      </OraTextField>
      <!-- Tells password managers whose password this is. After the fields: the first one is focused. -->
      <input type="text" autocomplete="username" :value="session.user?.email" readonly hidden />
    </template>

    <template v-else>
      <p class="text-body-medium text-on-surface-variant">
        We've sent a {{ PIN_LENGTH }}-digit code to {{ email }}. It works for 5 minutes. Changing
        your password signs you out on every device.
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
