<script setup lang="ts">
import { RouterLink } from 'vue-router'
import AuthLayout from '@/features/auth/presentation/components/AuthLayout.vue'
import EmergencyKitArt from '@/features/auth/presentation/components/EmergencyKitArt.vue'
import SecretKeyKit from '@/features/auth/presentation/components/SecretKeyKit.vue'
import StepProgress from '@/features/auth/presentation/components/StepProgress.vue'
import IconArrowLeft from '@/core/designsystem/icons/IconArrowLeft.vue'
import IconMail from '@/core/designsystem/icons/IconMail.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import { useRegistrationStore } from '@/features/auth/presentation/stores/registration'

/** A stand-in: no key is generated yet. */
const SECRET_KEY = 'UANGKU-7KQ2-M9XD-R4T-8HV'

const registration = useRegistrationStore()
</script>

<template>
  <AuthLayout>
    <template #art><EmergencyKitArt /></template>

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

    <StepProgress :current="4" :total="4" />

    <SecretKeyKit
      title="Your Emergency Kit"
      intro="Your Secret Key is essential for protecting your account. Here's what you need to know:"
      :steps="[
        'This Secret Key is uniquely generated for you.',
        'Uangku does not store your Secret Key.',
        'Keep it safe. Losing it may prevent you from accessing your data.',
      ]"
      :owner="{
        label: 'Your registered email address',
        value: registration.email,
        icon: IconMail,
      }"
      key-name="Secret Key"
      :secret-key="SECRET_KEY"
      kit-name="Emergency Kit"
      file-name="Uangku-Emergency-Kit.pdf"
      saved-note="Store it somewhere only you can reach."
      hint="Save your Emergency Kit to continue. We can't recover this key for you."
      :next="{ label: 'Continue to Uangku', to: { name: 'home' } }"
    />
  </AuthLayout>
</template>
