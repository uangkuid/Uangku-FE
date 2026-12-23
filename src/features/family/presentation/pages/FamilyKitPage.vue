<script setup lang="ts">
import SecretKeyKit from '@/features/auth/presentation/components/SecretKeyKit.vue'
import StepProgress from '@/features/auth/presentation/components/StepProgress.vue'
import FamilyFlowLayout from '@/features/family/presentation/components/FamilyFlowLayout.vue'
import FamilyNetworkPanel from '@/features/family/presentation/components/FamilyNetworkPanel.vue'
import IconFamily from '@/core/designsystem/icons/IconFamily.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import { familySecrets } from '@/features/family/presentation/familySecrets'
import { useFamilyKit } from '@/features/family/presentation/composables/useFamilyKit'
import { FAMILY_KIT_FILE } from '@/features/family/presentation/familyKitPdf'

// Read once: `familySecrets` is emptied while this screen is still leaving.
const { replaced } = familySecrets

const { familyName, secretKey, confirmed, held, save, print } = useFamilyKit()
</script>

<template>
  <FamilyFlowLayout>
    <template #panel><FamilyNetworkPanel :badge="IconKey" light-badge /></template>

    <StepProgress v-if="!replaced" :current="2" :total="2" />

    <OraBanner v-if="held" tone="error" role="alert">
      Save or print your Family Emergency Kit before you leave. We can't recover your Family Secret
      Key.
    </OraBanner>

    <SecretKeyKit
      title="Your Family Emergency Kit"
      intro="Your Family Secret Key is essential for protecting your family's shared data. Here's what you need to know:"
      :steps="[
        'This Secret Key is uniquely generated for your family.',
        'Uangku does not store your Secret Key.',
        'Keep it safe. Losing it may prevent you from accessing your data.',
        'Share it only with the people you invite to your family.',
      ]"
      :owner="{ label: 'Family Name', value: familyName, icon: IconFamily }"
      key-name="Family Secret Key"
      :secret-key="secretKey"
      kit-name="Family Emergency Kit"
      :file-name="FAMILY_KIT_FILE"
      :saved-note="
        replaced ? 'The former Secret Key opens nothing any more.' : 'Your family is ready.'
      "
      hint="Save your Family Emergency Kit to continue to your Family page. We can't recover this key for you."
      :next="{ label: 'Go to Family', to: { name: 'family' } }"
      :save="save"
      :print="print"
      v-model:confirmed="confirmed"
      confirm="I stored my Family Secret Key somewhere safe"
    />
  </FamilyFlowLayout>
</template>
