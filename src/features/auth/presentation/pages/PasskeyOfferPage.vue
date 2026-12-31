<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraBusyStatus from '@/core/designsystem/busy-status/OraBusyStatus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import IconPasskey from '@/core/designsystem/icons/IconPasskey.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { PIN_LENGTH } from '../../domain/model/Pin'
import AuthLayout from '../components/AuthLayout.vue'
import EmailedCodeField from '../components/EmailedCodeField.vue'
import { usePasskeyOffer } from '../composables/usePasskeyOffer'
import { addPasskeyFailure, offeredPasskeyFailure } from '../passkeyCopy'

const session = useSessionStore()
const {
  stage,
  code,
  sent,
  codeError,
  sending,
  resent,
  verifying,
  failure,
  reason,
  busy,
  canSubmit,
  canRetry,
  next,
  add,
  submitCode,
  backToOffer,
  resend,
  retry,
  confirm,
  cancel,
} = usePasskeyOffer()

const failed = computed(() => reason.value && offeredPasskeyFailure(reason.value))
const title = computed(() => {
  if (stage.value === 'code') return 'Check your email'
  if (stage.value === 'confirm') return 'One more step'
  if (stage.value === 'added') return 'Passkey added'
  if (stage.value === 'failed' && failed.value) return failed.value.title
  return 'Add a passkey'
})
const onward = computed(() => (typeof next.value === 'string' ? 'Continue' : 'Go to Home'))

// Each step's first field takes the focus, or its title where there is none.
const body = useTemplateRef('body')
const heading = useTemplateRef('heading')
watch(stage, () => (body.value?.querySelector('input') ?? heading.value)?.focus(), {
  flush: 'post',
})
</script>

<!--
  `Passkey — tawaran`: offered once, after a sign-in with the password or a sign-up. The password is
  not asked for again, the emailed code is.
-->
<template>
  <AuthLayout>
    <form ref="body" class="flex flex-col gap-4.5" novalidate @submit.prevent="submitCode">
      <span
        aria-hidden="true"
        class="grid size-18 place-items-center rounded-full bg-primary-container text-on-primary-container"
      >
        <IconPasskey class="size-8" />
      </span>
      <h1
        ref="heading"
        tabindex="-1"
        class="text-headline-medium font-medium outline-none max-sm:text-headline-small max-sm:font-medium"
      >
        {{ title }}
      </h1>

      <template v-if="stage === 'start'">
        <p class="text-body-large text-on-surface-variant">
          Next time, sign in with your fingerprint, face or screen lock instead of typing your
          password and Secret Key.
        </p>
        <OraBanner tone="neutral">
          <template #icon><IconPasskey /></template>
          A passkey also opens your data. Only add one on a device or password manager that is
          yours.
        </OraBanner>
        <OraBanner v-if="failure" tone="error" role="alert">{{ failure }}</OraBanner>
        <OraButton size="m" :disabled="busy" :aria-busy="sending" @click="add">
          <IconPasskey />
          {{ sending ? 'Sending code…' : 'Add passkey' }}
        </OraButton>
        <OraButton :as="RouterLink" :to="next" variant="text" size="m">Not now</OraButton>
      </template>

      <template v-else-if="stage === 'code'">
        <p class="text-body-large text-on-surface-variant">
          We've sent a {{ PIN_LENGTH }}-digit code to {{ sent?.email ?? session.user?.email }}. It
          works for 5 minutes.
        </p>
        <EmailedCodeField
          v-model="code"
          :error="codeError"
          :busy="busy"
          :sending="sending"
          :resent="resent"
          @resend="resend"
        />
        <OraBanner v-if="failure" tone="error" role="alert">{{ failure }}</OraBanner>
        <OraButton type="submit" size="m" :disabled="!canSubmit" :aria-busy="verifying">
          {{ verifying ? 'Checking…' : 'Continue' }}
        </OraButton>
        <OraButton variant="text" size="m" :disabled="busy" @click="backToOffer">Cancel</OraButton>
      </template>

      <template v-else-if="stage === 'waiting' || stage === 'saving'">
        <p class="text-body-large text-on-surface-variant">
          Follow the prompt from your device or password manager to save the passkey.
        </p>
        <OraBusyStatus>
          {{ stage === 'waiting' ? 'Waiting for your device…' : 'Saving your passkey…' }}
        </OraBusyStatus>
        <OraButton variant="text" size="m" :disabled="stage === 'saving'" @click="cancel">
          Cancel
        </OraButton>
      </template>

      <template v-else-if="stage === 'confirm'">
        <p class="text-body-large text-on-surface-variant">
          Use your new passkey once, so it can open your data.
        </p>
        <OraBanner v-if="reason" tone="error" role="alert">
          {{ addPasskeyFailure(reason).message }}
        </OraBanner>
        <OraButton size="m" @click="confirm">Use passkey</OraButton>
        <OraButton variant="text" size="m" @click="cancel">Cancel</OraButton>
      </template>

      <template v-else-if="stage === 'failed' && failed">
        <p class="text-body-large text-on-surface-variant">{{ failed.text }}</p>
        <OraButton v-if="canRetry" size="m" @click="retry">Try again</OraButton>
        <OraButton v-if="canRetry" :as="RouterLink" :to="next" variant="text" size="m">
          Not now
        </OraButton>
        <OraButton v-else :as="RouterLink" :to="next" size="m">{{ onward }}</OraButton>
      </template>

      <template v-else>
        <p class="text-body-large text-on-surface-variant">
          Next time, choose Sign in with passkey. Keep your Emergency Kit: you need it if you lose
          your passkey.
        </p>
        <OraButton :as="RouterLink" :to="next" size="m">{{ onward }}</OraButton>
      </template>
    </form>
  </AuthLayout>
</template>
