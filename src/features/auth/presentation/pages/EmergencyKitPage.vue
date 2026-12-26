<script setup lang="ts">
import AuthLayout from '@/features/auth/presentation/components/AuthLayout.vue'
import EmergencyKitArt from '@/features/auth/presentation/components/EmergencyKitArt.vue'
import SecretKeyKit from '@/features/auth/presentation/components/SecretKeyKit.vue'
import StepProgress from '@/features/auth/presentation/components/StepProgress.vue'
import { useEmergencyKit } from '@/features/auth/presentation/composables/useEmergencyKit'
import { EMERGENCY_KIT_FILE } from '@/features/auth/presentation/emergencyKitPdf'
import IconMail from '@/core/designsystem/icons/IconMail.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraCheckbox from '@/core/designsystem/checkbox/OraCheckbox.vue'

const { email, secretKey, remember, offlineMode, held, save, print } = useEmergencyKit()
</script>

<template>
  <AuthLayout>
    <template #art><EmergencyKitArt /></template>

    <StepProgress :current="4" :total="4" />

    <OraBanner v-if="held" tone="error" role="alert">
      Save or print your Emergency Kit before you leave. We can't recover your Secret Key.
    </OraBanner>

    <SecretKeyKit
      title="Your Emergency Kit"
      intro="Your account is ready. Your Secret Key is essential for protecting it. Here's what you need to know:"
      :steps="[
        'This Secret Key is uniquely generated for you.',
        'Orata does not store your Secret Key.',
        'Keep it safe. Losing it may prevent you from accessing your data.',
      ]"
      :owner="{ label: 'Your registered email address', value: email, icon: IconMail }"
      key-name="Secret Key"
      :secret-key="secretKey"
      kit-name="Emergency Kit"
      :file-name="EMERGENCY_KIT_FILE"
      saved-note="Store it somewhere only you can reach."
      hint="Save your Emergency Kit to continue. We can't recover this key for you."
      :next="{ label: 'Continue to Orata', to: { name: 'home' } }"
      :save="save"
      :print="print"
    >
      <template #options>
        <div class="flex flex-col">
          <label class="-ml-2.5 flex items-center gap-1 text-body-medium">
            <OraCheckbox v-model="remember" aria-describedby="remember-note" />
            {{ offlineMode ? 'Trust this device' : 'Remember Secret Key on this device' }}
          </label>
          <span id="remember-note" class="pl-7.5 text-body-small text-on-surface-variant">
            Only on a device you own. You'll then unlock with just your password{{
              offlineMode ? ', even without a connection' : ''
            }}.
          </span>
        </div>
      </template>
    </SecretKeyKit>
  </AuthLayout>
</template>
