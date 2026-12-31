<script setup lang="ts">
import { nextTick, onUnmounted, useTemplateRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import AccountCard from '@/features/auth/presentation/components/AccountCard.vue'
import AuthLayout from '@/features/auth/presentation/components/AuthLayout.vue'
import OtpField from '@/features/auth/presentation/components/OtpField.vue'
import PasskeySignInButton from '@/features/auth/presentation/components/PasskeySignInButton.vue'
import RemoveAccountDialog from '@/features/auth/presentation/components/RemoveAccountDialog.vue'
import StepProgress from '@/features/auth/presentation/components/StepProgress.vue'
import { useLoginForm } from '@/features/auth/presentation/composables/useLoginForm'
import { PIN_LENGTH } from '@/features/auth/domain/model/Pin'
import IconArrowLeft from '@/core/designsystem/icons/IconArrowLeft.vue'
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
import IconEye from '@/core/designsystem/icons/IconEye.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import IconMail from '@/core/designsystem/icons/IconMail.vue'
import IconPasskey from '@/core/designsystem/icons/IconPasskey.vue'
import IconPassword from '@/core/designsystem/icons/IconPassword.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraBusyStatus from '@/core/designsystem/busy-status/OraBusyStatus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCheckbox from '@/core/designsystem/checkbox/OraCheckbox.vue'
import OraDivider from '@/core/designsystem/divider/OraDivider.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import OraSnackbar from '@/core/designsystem/snackbar/OraSnackbar.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'
import { useSessionStore } from '@/core/session/sessionStore'

const {
  step,
  email,
  account,
  usesRememberedAccount,
  removableId,
  useAnotherAccount,
  removeAccount,
  password,
  secretKey,
  remember,
  useAnotherKey,
  needsKey,
  asksOfflineUse,
  offlineUse,
  showPassword,
  busy,
  pin,
  wrongPin,
  usesPin,
  canUsePin,
  togglePin,
  onUnlockWithPin,
  isPasskeySupported,
  passkeyStage,
  isPasskeyResting,
  passkeyFailure,
  passkeyVerified,
  usesPasskey,
  canUsePasskey,
  togglePasskey,
  onSignInWithPasskey,
  onUnlockWithPasskey,
  isLocked,
  isOffline,
  offlineMode,
  usesRememberedKey,
  emailError,
  passwordError,
  secretKeyError,
  message,
  hasFailure,
  onContinue,
  backToEmail,
  changeAccount,
  onSignIn,
} = useLoginForm()

// What ended the session, e.g. a changed password, is confirmed for a while, and once.
const session = useSessionStore()
let dismissal: ReturnType<typeof setTimeout> | undefined
// It can also arrive after this screen: a lost answer is settled once the session has ended.
watch(
  () => session.confirmation,
  (confirmation) => {
    clearTimeout(dismissal)
    if (confirmation) dismissal = setTimeout(session.dismissConfirmation, 8_000)
  },
  { immediate: true },
)
onUnmounted(() => {
  clearTimeout(dismissal)
  session.dismissConfirmation()
})

// The PIN takes the focus when it is asked for, and again after a wrong one or a failure.
const pinField = useTemplateRef('pinField')
watch(
  [usesPin, busy],
  async ([shown, isBusy]) => {
    if (!shown || isBusy) return
    await nextTick()
    pinField.value?.querySelector('input')?.focus()
  },
  { immediate: true },
)

// It is under the form, below the edge of a phone's screen when the PIN gives way to the password.
const banner = useTemplateRef('banner')
watch([usesPin, usesPasskey], async ([pinShown, passkeyShown]) => {
  if (pinShown || passkeyShown) return
  await nextTick()
  banner.value?.$el.scrollIntoView?.({ block: 'nearest' })
})

const removal = useOverlay<string>()
/** What the dialog was opened from, which takes the focus back once the dialog is gone. */
let opener: HTMLElement | null = null

function onAskRemoval() {
  if (!removableId.value) return
  opener = document.activeElement as HTMLElement | null
  removal.open(removableId.value)
}

// The question is about the account on the screen: it goes with it.
watch(removableId, () => removal.close())

// Not while it is leaving, still a modal. Focus that has moved on since is left where it is.
function onRemovalGone() {
  if (document.activeElement === document.body) opener?.focus()
}

function onRemove() {
  const userId = removal.payload
  removal.close()
  if (userId) void removeAccount(userId)
}

function onUnlock() {
  if (usesPasskey.value) return onUnlockWithPasskey()
  return usesPin.value ? onUnlockWithPin() : onSignIn()
}
</script>

<template>
  <AuthLayout>
    <OraBanner
      v-if="message && (step === 'email' || (usesRememberedAccount && !hasFailure))"
      tone="error"
      role="alert"
      >{{ message }}</OraBanner
    >

    <template v-if="step === 'unlock' && !isLocked && !usesRememberedAccount" #back>
      <OraIconButton label="Back to email" class="text-on-surface!" @click="backToEmail">
        <IconArrowLeft />
      </OraIconButton>
    </template>

    <StepProgress
      v-if="!usesPasskey && !usesRememberedAccount"
      :current="step === 'email' ? 1 : 2"
      :total="2"
    />

    <form
      v-if="step === 'email'"
      class="flex flex-col gap-4.5"
      novalidate
      @submit.prevent="onContinue"
    >
      <h1 class="text-headline-medium font-medium max-sm:text-headline-small max-sm:font-medium">
        Welcome Back to Orata
      </h1>
      <p class="text-body-large text-on-surface-variant">
        Your journey to smarter financial management continues. Log in to access your personalized
        dashboard.
      </p>

      <template v-if="isPasskeySupported">
        <PasskeySignInButton
          :stage="passkeyStage"
          :disabled="isPasskeyResting"
          :failure="passkeyFailure"
          @use="onSignInWithPasskey"
        />

        <OraDivider>OR</OraDivider>
      </template>

      <OraTextField
        id="email"
        v-model="email"
        label="Email"
        type="email"
        inputmode="email"
        autocomplete="username"
        placeholder="Enter your email address"
        required
        :error="emailError"
      >
        <template #icon><IconMail /></template>
      </OraTextField>

      <OraButton type="submit" size="m" :disabled="passkeyStage === 'opening'">Continue</OraButton>
    </form>

    <form v-else class="flex flex-col gap-4.5" novalidate @submit.prevent="onUnlock">
      <h1 class="text-headline-medium font-medium max-sm:text-headline-small max-sm:font-medium">
        {{ usesRememberedAccount ? 'Welcome back' : 'Unlock your data' }}
      </h1>
      <p class="text-body-large text-on-surface-variant">
        <template v-if="usesRememberedAccount && !passkeyVerified">
          Enter your password{{ usesRememberedKey ? '' : ' and Secret Key' }} to open your data.
        </template>
        <template v-else-if="usesPasskey">
          You're still signed in. Use your passkey to unlock your data.
        </template>
        <template v-else-if="isOffline">
          You can unlock Orata on this device without a connection.
        </template>
        <template v-else-if="isLocked">
          You're still signed in, but your data stays locked after the page reloads.
        </template>
        <template v-if="usesPin">Enter your PIN to unlock it.</template>
        <template v-else-if="passkeyVerified">
          You're verified, but this passkey can't open your data here. Enter your password{{
            usesRememberedKey ? '' : ' and Secret Key'
          }}.
        </template>
        <template v-else-if="!usesPasskey && !usesRememberedAccount">
          Enter your password and secret key. Both stay on this device and are never sent to us.
        </template>
      </p>

      <template v-if="account">
        <AccountCard
          :name="account.name"
          :email="account.email"
          :action="isLocked ? 'Sign out' : 'Remove'"
          :action-label="isLocked ? 'Not you? Sign out' : 'Remove account'"
          :disabled="busy || passkeyStage === 'opening' || (isLocked && passkeyStage !== 'idle')"
          @action="isLocked ? changeAccount() : onAskRemoval()"
        />
        <!-- Tells a password manager whose password this is. -->
        <input
          class="sr-only"
          type="email"
          name="username"
          autocomplete="username"
          :value="email"
          readonly
          tabindex="-1"
          aria-hidden="true"
        />
      </template>
      <OraTextField
        v-else
        id="locked-email"
        :model-value="email.trim()"
        label="Email"
        type="email"
        autocomplete="username"
        required
        readonly
      >
        <template #icon><IconMail /></template>
        <template #trailing>
          <OraDivider vertical />
          <OraButton variant="text" aria-label="Change email" @click="backToEmail">
            Change
          </OraButton>
        </template>
      </OraTextField>

      <div v-if="usesPin" ref="pinField">
        <OtpField v-model="pin" :length="PIN_LENGTH" :error="wrongPin" mask>
          <template #label>PIN</template>
        </OtpField>
      </div>
      <template v-else-if="!usesPasskey">
        <OraTextField
          id="password"
          v-model="password"
          label="Password"
          :type="showPassword ? 'text' : 'password'"
          autocomplete="current-password"
          placeholder="Enter your password"
          required
          :error="passwordError"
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

        <div
          v-if="usesRememberedKey"
          class="flex items-center gap-3 rounded-field bg-surface-container-high py-2 pr-2 pl-4 text-body-medium"
        >
          <IconKey class="size-5 text-on-surface-variant" />
          <span class="flex-1">Secret Key saved on this device</span>
          <OraButton variant="text" @click="useAnotherKey = true">Use another</OraButton>
        </div>
        <OraTextField
          v-else
          id="secret-key"
          v-model="secretKey"
          label="Secret Key"
          type="text"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          placeholder="ORATA-XXXXXX-XXXXXX-XXXXX-XXXXX-XXXXX"
          required
          :error="secretKeyError"
        >
          <template #icon><IconKey /></template>
        </OraTextField>
        <div v-if="asksOfflineUse" class="-my-2 flex flex-col">
          <label class="-ml-2.5 flex items-center gap-1 text-body-medium">
            <OraCheckbox v-model="offlineUse" aria-describedby="offline-use-note" />
            Also use it without a connection
          </label>
          <span id="offline-use-note" class="pl-7.5 text-body-small text-on-surface-variant">
            New: Orata now opens offline. Tick this only on a device you own: your password alone
            will unlock it. Otherwise you'll also enter your Secret Key when offline.
          </span>
        </div>
        <p v-if="needsKey" class="-mt-2 text-body-small text-on-surface-variant">
          The Secret Key saved on this device is only used with a connection.
        </p>
        <div v-else-if="!usesRememberedKey" class="-my-2 flex flex-col">
          <label class="-ml-2.5 flex items-center gap-1 text-body-medium">
            <OraCheckbox
              v-model="remember"
              :aria-describedby="offlineMode ? 'remember-note' : undefined"
            />
            Remember Secret Key on this device
          </label>
          <span
            v-if="offlineMode"
            id="remember-note"
            class="pl-7.5 text-body-small text-on-surface-variant"
          >
            Only on a device you own. You'll then unlock with just your password, even without a
            connection.
          </span>
        </div>
      </template>

      <OraBusyStatus
        v-if="
          busy || passkeyStage === 'opening' || (!usesRememberedAccount && passkeyStage !== 'idle')
        "
      >
        Unlocking your data…
      </OraBusyStatus>
      <OraButton v-else-if="usesPasskey" type="submit" size="m" :disabled="isPasskeyResting">
        <IconPasskey />
        Unlock with passkey
      </OraButton>
      <OraButton v-else type="submit" size="m" :disabled="usesPin && pin.length < PIN_LENGTH">
        {{ usesPin ? 'Unlock' : 'Sign in' }}
      </OraButton>
      <OraButton v-if="canUsePin && !usesPasskey && !busy" variant="text" @click="togglePin">
        {{ usesPin ? 'Use password instead' : 'Use PIN instead' }}
      </OraButton>
      <OraButton
        v-if="canUsePasskey && !usesPasskey && !busy"
        variant="text"
        @click="togglePasskey"
      >
        Use passkey instead
      </OraButton>

      <OraBanner
        v-if="message && !(usesRememberedAccount && !hasFailure)"
        ref="banner"
        tone="error"
        :role="hasFailure ? 'alert' : undefined"
      >
        {{ message }}
      </OraBanner>

      <template v-if="usesRememberedAccount && isPasskeySupported && passkeyStage !== 'opening'">
        <OraDivider>OR</OraDivider>
        <PasskeySignInButton
          :stage="passkeyStage"
          :disabled="busy || isPasskeyResting"
          :failure="passkeyFailure"
          @use="onSignInWithPasskey"
        />
      </template>
    </form>

    <p v-if="usesPasskey" class="mt-1 text-center text-body-medium text-on-surface-variant">
      Prefer typing?
      <button
        type="button"
        class="focus-ring cursor-pointer rounded-corner-xs text-label-large font-semibold text-primary hover:underline disabled:cursor-default disabled:opacity-60"
        :disabled="passkeyStage === 'opening'"
        @click="togglePasskey"
      >
        {{ canUsePin ? 'Use PIN instead' : 'Use password instead' }}
      </button>
    </p>
    <p
      v-else-if="usesRememberedAccount"
      class="mt-1 text-center text-body-medium text-on-surface-variant"
    >
      Not you?
      <button
        type="button"
        class="focus-ring cursor-pointer rounded-corner-xs text-label-large font-semibold text-primary hover:underline disabled:cursor-default disabled:opacity-60"
        :disabled="busy || passkeyStage === 'opening'"
        @click="useAnotherAccount"
      >
        Use another account
      </button>
    </p>
    <p v-else class="mt-1 text-center text-body-medium text-on-surface-variant">
      New to Orata?
      <!-- A sign-in under way cannot be stopped, and would replace the sign-up page. -->
      <span
        v-if="busy || passkeyStage === 'opening'"
        class="text-label-large font-semibold text-primary opacity-60"
      >
        Create account
      </span>
      <RouterLink
        v-else
        :to="{ name: 'register' }"
        class="focus-ring rounded-corner-xs text-label-large font-semibold text-primary hover:underline"
      >
        Create account
      </RouterLink>
    </p>

    <OraOverlay @left="onRemovalGone">
      <RemoveAccountDialog v-if="removal.isOpen" @close="removal.close" @confirm="onRemove" />
    </OraOverlay>

    <OraSnackbar
      v-if="session.confirmation"
      class="fixed bottom-8 left-1/2 z-40 w-max max-w-[calc(100%-32px)] -translate-x-1/2 max-sm:bottom-4 max-sm:w-[calc(100%-32px)]"
    >
      <template #icon><IconCheck /></template>
      {{ session.confirmation }}
    </OraSnackbar>
  </AuthLayout>
</template>
