<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import StepProgress from '@/features/auth/presentation/components/StepProgress.vue'
import FamilyBenefits from '@/features/family/presentation/components/FamilyBenefits.vue'
import FamilyFlowLayout from '@/features/family/presentation/components/FamilyFlowLayout.vue'
import FamilyNetworkPanel from '@/features/family/presentation/components/FamilyNetworkPanel.vue'
import { FamilyInviteError } from '@/features/family/domain/model/familyInvites'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { familySecrets } from '@/features/family/presentation/familySecrets'
import { scannedInvite } from '@/features/family/presentation/scannedInvite'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import IconArrowLeft from '@/core/designsystem/icons/IconArrowLeft.vue'
import IconJoin from '@/core/designsystem/icons/IconJoin.vue'
import IconShield from '@/core/designsystem/icons/IconShield.vue'
import OraAvatar from '@/core/designsystem/avatar/OraAvatar.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraBusyStatus from '@/core/designsystem/busy-status/OraBusyStatus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraTag from '@/core/designsystem/tag/OraTag.vue'

const router = useRouter()
const family = useFamilyStore()

// Copies: `scannedInvite` is emptied when this screen is left. `familyGuard` keeps out a visit
// without a scan.
const invitation = scannedInvite.preview
let qrFrame = scannedInvite.qrFrame

const busy = ref(false)
const failure = ref('')
/** The scanned code is spent: only a new scan can go on. */
const spent = ref(false)
let active = true
onUnmounted(() => {
  active = false
  qrFrame = ''
  scannedInvite.clear()
})

async function join() {
  if (busy.value || spent.value || !invitation) return
  busy.value = true
  failure.value = ''
  try {
    const joined = await family.joinWithQr(qrFrame)
    // The membership is recorded either way; the user goes on only if they did not leave meanwhile.
    if (!active) return
    // The QR carried the Family Secret Key and it opened the family: the member saves their own
    // copy. Otherwise the Family screen asks for the key, or says an admin has to give it.
    if (joined.keyOpened && joined.secretKey) {
      familySecrets.secretKey = joined.secretKey
      familySecrets.familyName = invitation.familyName
      await router.replace({ name: 'family-join-kit' })
    } else {
      await router.replace({ name: 'family' })
    }
  } catch (error) {
    spent.value = error instanceof FamilyInviteError && error.reason !== 'alreadyInFamily'
    failure.value = familyErrorCopy(error, 'join the family')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <FamilyFlowLayout>
    <template #panel><FamilyNetworkPanel :badge="IconJoin" /></template>

    <OraIconButton
      :as="RouterLink"
      :to="{ name: 'family-join' }"
      label="Back to scan"
      class="-mb-2 -ml-2 self-start text-on-surface!"
    >
      <IconArrowLeft />
    </OraIconButton>
    <StepProgress :current="2" :total="3" />

    <div v-if="invitation" class="flex flex-col gap-4 max-sm:flex-1">
      <h1
        class="font-display text-display-small font-bold max-sm:text-headline-small max-sm:font-bold"
      >
        {{ invitation.familyName }} has invited you
      </h1>
      <div
        class="flex items-center gap-3.5 rounded-list-outer bg-surface-container-low px-4 py-3.5"
      >
        <OraAvatar size="sm" :initials="invitation.inviterName.charAt(0)" />
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="text-title-small font-semibold"
            >Invited by {{ invitation.inviterName }}</span
          >
          <span class="text-body-small text-on-surface-variant">
            {{ invitation.memberCount }} {{ invitation.memberCount === 1 ? 'member' : 'members' }}
          </span>
        </span>
        <OraTag size="m">Admin</OraTag>
      </div>
      <p class="text-body-large text-on-surface-variant">
        Join Family Sharing to manage money together with your trusted circle. Share wallets and
        track spending as a team, securely and privately.
      </p>
      <p v-if="!invitation.hasSecretKey" class="text-body-medium text-on-surface-variant">
        This invitation does not carry the Family Secret Key. After joining, enter it or ask an
        admin to give you the key.
      </p>
      <FamilyBenefits class="mt-1" />
      <p class="mt-1 flex items-start gap-2 text-body-small text-on-surface-variant max-sm:mt-auto">
        <IconShield class="mt-px size-4 flex-none" />
        Only join a family you know. Members can see the wallets and transactions shared with the
        family, not your personal ones.
      </p>

      <OraBanner v-if="failure" tone="error" role="alert">{{ failure }}</OraBanner>

      <OraBusyStatus v-if="busy">Joining…</OraBusyStatus>
      <div v-else class="mt-2 flex flex-wrap gap-3">
        <OraButton
          :as="RouterLink"
          :to="{ name: 'family-start' }"
          variant="outlined"
          size="m"
          class="flex-1! border-outline!"
        >
          Not now
        </OraButton>
        <OraButton
          v-if="spent"
          :as="RouterLink"
          :to="{ name: 'family-join' }"
          size="m"
          class="flex-[1.4]!"
        >
          Scan again
        </OraButton>
        <OraButton v-else size="m" class="flex-[1.4]!" @click="join">
          <IconJoin class="size-5!" />
          Join family
        </OraButton>
      </div>
    </div>
  </FamilyFlowLayout>
</template>
