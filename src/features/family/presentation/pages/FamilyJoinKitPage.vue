<script setup lang="ts">
import SecretKeyKit from '@/features/auth/presentation/components/SecretKeyKit.vue'
import StepProgress from '@/features/auth/presentation/components/StepProgress.vue'
import FamilyFlowLayout from '@/features/family/presentation/components/FamilyFlowLayout.vue'
import FamilyNetworkPanel from '@/features/family/presentation/components/FamilyNetworkPanel.vue'
import IconFamily from '@/core/designsystem/icons/IconFamily.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import { useFamilyKit } from '@/features/family/presentation/composables/useFamilyKit'
import { FAMILY_KIT_FILE } from '@/features/family/presentation/familyKitPdf'

const { familyName, secretKey, confirmed, held, save, print } = useFamilyKit()
</script>

<template>
  <FamilyFlowLayout>
    <template #panel><FamilyNetworkPanel :badge="IconKey" light-badge /></template>

    <StepProgress :current="3" :total="3" />

    <OraBanner tone="success" role="status">
      Welcome to {{ familyName }}! You’ve joined, and this Family Secret Key unlocks the family’s
      shared wallets and transactions.
    </OraBanner>

    <OraBanner v-if="held" tone="error" role="alert">
      Save or print your Family Emergency Kit before you leave. We can't recover your Family Secret
      Key.
    </OraBanner>

    <SecretKeyKit
      title="Your Family Emergency Kit"
      intro="This key was created by your family admin and is shared only with members. Here's what you need to know:"
      :steps="[
        'This Secret Key belongs to this family only.',
        'Uangku does not store your Secret Key.',
        'Keep it safe. Losing it may prevent you from accessing your data.',
        'You need it to open the family on another device.',
      ]"
      :owner="{ label: 'Family Name', value: familyName, icon: IconFamily }"
      key-name="Family Secret Key"
      :secret-key="secretKey"
      kit-name="Family Emergency Kit"
      :file-name="FAMILY_KIT_FILE"
      saved-note="You’re all set."
      hint="Save your Family Emergency Kit to continue to your Family page. We can't recover this key for you."
      :next="{ label: 'Go to Family', to: { name: 'family' } }"
      :save="save"
      :print="print"
      v-model:confirmed="confirmed"
      confirm="I stored my Family Secret Key somewhere safe"
    />
  </FamilyFlowLayout>
</template>
