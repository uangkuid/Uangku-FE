<script setup lang="ts">
import { computed, ref } from 'vue'
import { onBeforeRouteLeave, RouterLink } from 'vue-router'
import StepProgress from '@/features/auth/presentation/components/StepProgress.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { familySecrets } from '@/features/family/presentation/familySecrets'
import { useUnloadWarning } from '@/features/auth/presentation/composables/useUnloadWarning'
import FamilyFlowLayout from '@/features/family/presentation/components/FamilyFlowLayout.vue'
import FamilyNetworkPanel from '@/features/family/presentation/components/FamilyNetworkPanel.vue'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import IconArrowLeft from '@/core/designsystem/icons/IconArrowLeft.vue'
import IconArrowRight from '@/core/designsystem/icons/IconArrowRight.vue'
import IconFamily from '@/core/designsystem/icons/IconFamily.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraBusyStatus from '@/core/designsystem/busy-status/OraBusyStatus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'

const NAME_LIMIT = 30
const MIN_LENGTH = 3

const name = ref('')
const tried = ref(false)
const family = useFamilyStore()
/** Idle until the user submits; busy while the keys are made and the family is sent; then done. */
const phase = ref<'idle' | 'busy' | 'done'>('idle')
const failure = ref('')

/**
 * The Family Secret Key is made here and shown only on the next screen: a reload, or leaving by
 * another way, loses it. So it is at stake from the moment it is being made until the kit opens.
 */
const keyAtStake = () =>
  phase.value === 'busy' || (phase.value === 'done' && familySecrets.secretKey !== '')
useUnloadWarning(() => keyAtStake() && useSessionStore().status === 'unlocked')

/** The user tried to leave through the page while the key is only here. */
const held = ref(false)
onBeforeRouteLeave((to) => {
  // The session ended, or the kit is where this goes: nothing to hold back.
  if (useSessionStore().status !== 'unlocked' || to.name === 'family-kit' || !keyAtStake()) {
    return true
  }
  held.value = true
  return false
})

const error = computed(() => {
  const clean = name.value.trim()
  if (!tried.value || clean.length >= MIN_LENGTH) return ''
  return clean ? `Use at least ${MIN_LENGTH} characters` : 'Family name is required'
})

async function submit() {
  if (phase.value !== 'idle') return
  tried.value = true
  if (name.value.trim().length < MIN_LENGTH) return
  phase.value = 'busy'
  failure.value = ''
  try {
    await family.create(name.value)
    phase.value = 'done'
  } catch (error) {
    phase.value = 'idle'
    failure.value = familyErrorCopy(error, 'create your family')
  }
}
</script>

<template>
  <FamilyFlowLayout>
    <template #panel><FamilyNetworkPanel :badge="IconPlus" /></template>

    <OraIconButton
      :as="RouterLink"
      :to="{ name: 'family-start' }"
      label="Back to Family"
      class="-mb-2 -ml-2 self-start text-on-surface!"
    >
      <IconArrowLeft />
    </OraIconButton>
    <StepProgress :current="1" :total="2" />

    <form class="flex flex-col gap-4 max-sm:flex-1" novalidate @submit.prevent="submit">
      <h1
        class="text-headline-medium font-semibold max-sm:text-headline-small max-sm:font-semibold"
      >
        Create Family
      </h1>
      <p class="text-body-large text-on-surface-variant">
        Create a Family to securely share wallets and transactions with up to 5 members. Keep your
        finances transparent while ensuring privacy and security.
      </p>
      <div class="relative mt-2 flex flex-col">
        <OraTextField
          id="family-name"
          v-model="name"
          label="Name"
          type="text"
          autocomplete="off"
          placeholder="Enter family name"
          required
          :maxlength="NAME_LIMIT"
          :error="error"
          supporting-text="Everyone you invite will see this name."
          @input="failure = ''"
        >
          <template #icon><IconFamily /></template>
        </OraTextField>
        <span
          aria-hidden="true"
          class="self-end pt-1 text-body-small text-on-surface-variant tabular-nums"
        >
          {{ name.length }}/{{ NAME_LIMIT }}
        </span>
      </div>

      <OraBanner v-if="failure" tone="error" role="alert" class="mt-2">{{ failure }}</OraBanner>
      <OraBanner v-if="held" tone="error" role="alert" class="mt-2">
        Your Family Secret Key is only shown in the Family Emergency Kit, and we can't recover it.
        Stay until your family is ready, then open the kit.
      </OraBanner>
      <OraButton
        v-if="phase === 'idle'"
        type="submit"
        size="m"
        class="mt-2"
        :class="failure ? '' : 'max-sm:mt-auto'"
      >
        Create Family
      </OraButton>
      <OraBusyStatus v-else-if="phase === 'busy'" class="mt-2 max-sm:mt-auto">
        Generating Family Secret Key…
      </OraBusyStatus>
      <template v-else>
        <OraBanner tone="success" role="status" class="mt-2 max-sm:mt-auto">
          <strong class="font-semibold">{{ name.trim() }} created.</strong> Its Secret Key was
          generated on this device.
        </OraBanner>
        <OraButton :as="RouterLink" :to="{ name: 'family-kit' }" size="m">
          View Family Emergency Kit
          <IconArrowRight class="size-5!" />
        </OraButton>
      </template>
    </form>

    <p class="flex items-start gap-2 text-body-small text-on-surface-variant">
      <IconKey class="mt-px size-4 flex-none" />
      A separate Family Secret Key is generated on this device. You'll save it in the next step.
    </p>
  </FamilyFlowLayout>
</template>
