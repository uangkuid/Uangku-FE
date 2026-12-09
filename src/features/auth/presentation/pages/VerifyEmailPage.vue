<script setup lang="ts">
import { RouterLink } from 'vue-router'
import AuthLayout from '@/features/auth/presentation/components/AuthLayout.vue'
import OtpField from '@/features/auth/presentation/components/OtpField.vue'
import StepProgress from '@/features/auth/presentation/components/StepProgress.vue'
import VerifyEmailArt from '@/features/auth/presentation/components/VerifyEmailArt.vue'
import { useEmailVerification } from '@/features/auth/presentation/composables/useEmailVerification'
import { useRegistrationStore } from '@/features/auth/presentation/stores/registration'
import { CODE_LENGTH } from '@/features/auth/domain/usecase/registration'
import IconArrowLeft from '@/core/designsystem/icons/IconArrowLeft.vue'
import IconInfo from '@/core/designsystem/icons/IconInfo.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraBusyStatus from '@/core/designsystem/busy-status/OraBusyStatus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'

const registration = useRegistrationStore()
const { code, codeError, failure, sending, resent, resendIn, creating, send, submit } =
  useEmailVerification()
</script>

<template>
  <AuthLayout>
    <template #art><VerifyEmailArt /></template>

    <template #back>
      <OraIconButton
        :as="RouterLink"
        :to="{ name: 'secret-key' }"
        label="Back to Generate Secret Key"
        class="text-on-surface!"
      >
        <IconArrowLeft />
      </OraIconButton>
    </template>

    <StepProgress :current="3" :total="4" />

    <form class="flex flex-col gap-4" novalidate @submit.prevent="submit">
      <h1
        class="text-headline-medium font-semibold max-sm:text-headline-small max-sm:font-semibold"
      >
        Verify Your Email
      </h1>
      <p class="text-body-large text-on-surface-variant">
        We email you a 6-digit code. Enter it below to verify your address and create your account.
      </p>

      <OtpField v-model="code" class="mt-2" :length="CODE_LENGTH" :error="codeError">
        <template #label>
          {{ registration.ticket ? 'Verification code sent to' : 'Verification code for' }}
          <strong class="font-semibold">{{ registration.email }}</strong>
        </template>
      </OtpField>

      <div
        class="flex flex-wrap items-center justify-between gap-3 text-body-medium text-on-surface-variant"
      >
        <span role="status">
          <template v-if="sending">Sending a code…</template>
          <template v-else-if="resent">New code sent. Check your inbox.</template>
          <template v-else>Didn't get the code?</template>
        </span>
        <span class="inline-flex gap-1">
          <OraButton variant="text" :disabled="sending || creating || resendIn > 0" @click="send">
            {{ resendIn > 0 ? `Resend code (${resendIn}s)` : 'Resend code' }}
          </OraButton>
          <OraButton :as="RouterLink" :to="{ name: 'register' }" variant="text">
            Change email
          </OraButton>
        </span>
      </div>

      <OraBusyStatus v-if="creating" class="mt-2">Creating your account…</OraBusyStatus>
      <OraButton v-else type="submit" size="m" class="mt-2" :disabled="sending">Verify</OraButton>

      <OraBanner v-if="failure" tone="error" role="alert">{{ failure }}</OraBanner>
    </form>

    <p class="flex items-start gap-2 text-body-small text-on-surface-variant">
      <IconInfo class="mt-px size-4 flex-none" />
      Can't find the email? Check your spam folder. The code expires in 5 minutes.
    </p>
  </AuthLayout>
</template>
