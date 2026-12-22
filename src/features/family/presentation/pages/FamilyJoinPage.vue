<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import FamilyFlowLayout from '@/features/family/presentation/components/FamilyFlowLayout.vue'
import QrScanner from '@/features/family/presentation/components/QrScanner.vue'
import { scannedInvite } from '@/features/family/presentation/scannedInvite'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import { familyInviteUseCases } from '@/features/family/di'
import IconArrowLeft from '@/core/designsystem/icons/IconArrowLeft.vue'
import IconJoin from '@/core/designsystem/icons/IconJoin.vue'
import IconQrCode from '@/core/designsystem/icons/IconQrCode.vue'
import IconShield from '@/core/designsystem/icons/IconShield.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraBusyStatus from '@/core/designsystem/busy-status/OraBusyStatus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraDivider from '@/core/designsystem/divider/OraDivider.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import StepProgress from '@/features/auth/presentation/components/StepProgress.vue'

const CODE_LENGTH = 8

const router = useRouter()
const family = useFamilyStore()
const isPhone = useIsPhone()

const reading = ref(false)
const scanFailure = ref('')

/** Shows who invites before anything is joined. */
async function onScan(qrFrame: string) {
  if (reading.value || busy.value) return
  reading.value = true
  scanFailure.value = ''
  try {
    const preview = await familyInviteUseCases.readInvite(qrFrame)
    if (!active) return
    scannedInvite.qrFrame = qrFrame
    scannedInvite.preview = preview
    await router.push({ name: 'family-invitation' })
  } catch (error) {
    scanFailure.value = familyErrorCopy(error, 'read the invitation')
  } finally {
    reading.value = false
  }
}

const code = ref('')
const failure = ref('')
const busy = ref(false)
let active = true
onUnmounted(() => (active = false))

/** Keeps letters and digits only, grouped as `XXXX-XXXX`. */
function onInput(event: Event) {
  const field = event.target as HTMLInputElement
  const raw = field.value
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, CODE_LENGTH)
  code.value = raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw
  // The field may hold characters that leave the code as it was, so it is rewritten too.
  field.value = code.value
  failure.value = ''
}

const complete = computed(() => code.value.replace('-', '').length === CODE_LENGTH)

async function join() {
  // One at a time with a scan being read, so neither takes the user away from the other.
  if (busy.value || reading.value || !complete.value) return
  busy.value = true
  failure.value = ''
  try {
    await family.join(code.value)
    // Whether the family key opened or not, the Family screen takes it from here: it shows the
    // family, or asks for the Family Secret Key, or says an admin has to give the key.
    // The membership is recorded either way; the user goes on only if they did not leave meanwhile.
    if (active) await router.replace({ name: 'family' })
  } catch (error) {
    failure.value = familyErrorCopy(error, 'join the family')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <FamilyFlowLayout>
    <template v-if="!isPhone" #panel>
      <QrScanner :busy="reading" @scan="onScan" />
    </template>

    <OraIconButton
      :as="RouterLink"
      :to="{ name: 'family-start' }"
      label="Back to Family"
      class="-mb-2 -ml-2 self-start text-on-surface!"
    >
      <IconArrowLeft />
    </OraIconButton>
    <StepProgress :current="1" :total="3" />

    <form novalidate class="flex flex-col gap-6 max-sm:flex-1 max-sm:gap-4" @submit.prevent="join">
      <div class="flex flex-col gap-4">
        <h1
          class="text-headline-medium font-semibold max-sm:text-headline-small max-sm:font-semibold"
        >
          Join a family
        </h1>
        <p class="text-body-large text-on-surface-variant">
          Ask the family admin to open
          <strong class="font-semibold text-on-surface">Family › Invite member</strong> and show you
          their invitation. Scan its QR code, or type its code. It works once, for a few minutes.
        </p>
      </div>

      <!-- Beside the content on a wide window; in it on a phone. -->
      <QrScanner v-if="isPhone" :busy="reading" @scan="onScan" />
      <OraBanner v-if="scanFailure" tone="error" role="alert">{{ scanFailure }}</OraBanner>

      <OraDivider>or enter an invite code</OraDivider>

      <OraTextField
        id="invite-code"
        v-model="code"
        label="Invite code"
        type="text"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        placeholder="XXXX-XXXX"
        :disabled="busy"
        supporting-text="8 letters or numbers, shared by the family admin."
        @input="onInput"
      >
        <template #icon><IconQrCode /></template>
      </OraTextField>

      <OraBanner v-if="failure" tone="error" role="alert">{{ failure }}</OraBanner>

      <OraBusyStatus v-if="busy" class="max-sm:mt-auto">Joining…</OraBusyStatus>
      <OraButton
        v-else
        type="submit"
        size="m"
        class="max-sm:mt-auto"
        :disabled="!complete || reading"
      >
        <IconJoin class="size-5!" />
        Join family
      </OraButton>

      <p class="flex items-start gap-2 text-body-small text-on-surface-variant">
        <IconShield class="mt-px size-4 flex-none" />
        Only join a family you know. Members can see the wallets and transactions shared with the
        family, not your personal ones.
      </p>
    </form>
  </FamilyFlowLayout>
</template>
