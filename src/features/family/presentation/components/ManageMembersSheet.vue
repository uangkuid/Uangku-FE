<script setup lang="ts">
import { computed, ref } from 'vue'
import OraAvatar from '@/core/designsystem/avatar/OraAvatar.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraFab from '@/core/designsystem/fab/OraFab.vue'
import IconClose from '@/core/designsystem/icons/IconClose.vue'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import type { FamilyMember } from '@/features/family/domain/model/familyMembers'
import ManageMemberSheet from '@/features/family/presentation/components/ManageMemberSheet.vue'
import MemberVerifySheet from '@/features/family/presentation/components/MemberVerifySheet.vue'
import RemoveMemberDialog from '@/features/family/presentation/components/RemoveMemberDialog.vue'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { sealedNameText } from '@/features/family/presentation/memberName'
import { useFamilyStore } from '@/features/family/presentation/stores/family'

const emit = defineEmits<{
  close: []
  /** The admin asked to invite someone. */
  invite: []
  /** A member was taken out of the family. */
  removed: [name: string]
}>()

const family = useFamilyStore()
const session = useSessionStore()
const verify = useOverlay<FamilyMember>()
const manage = useOverlay<FamilyMember>()
const removing = useOverlay<FamilyMember>()
const busy = ref(false)
const message = ref('')
const failed = ref(false)

const label = (member: FamilyMember) => sealedNameText(member.name, 'Family member')
const isMe = (member: FamilyMember) => member.userId === session.user?.id
/** Someone whose keys matter right now: they wait for the key, or their name could not be trusted. */
const needsVerifying = (member: FamilyMember) =>
  member.keyStatus === 'pending' || member.name.state === 'unverified'
/** Admins manage everyone but the owner and themself (they leave from the family's settings). */
const canManage = (member: FamilyMember) =>
  family.isAdmin && !isMe(member) && member.role !== 'Owner'

const count = computed(() => family.details?.memberCount ?? family.members.length)
const waiting = computed(() => family.members.filter((member) => member.keyStatus === 'pending'))

async function run(step: () => Promise<void>, whatFailed: string) {
  if (busy.value) return
  busy.value = true
  message.value = ''
  failed.value = false
  try {
    await step()
  } catch (error) {
    failed.value = true
    message.value = familyErrorCopy(error, whatFailed)
  } finally {
    busy.value = false
  }
}

function grant() {
  void run(async () => {
    const given = await family.grantPending()
    message.value = given
      ? `Gave the family key to ${given} ${given === 1 ? 'member' : 'members'}.`
      : 'No one could be given the key yet. Verify their safety number first.'
  }, 'give the family key')
}

function remove(member: FamilyMember) {
  const name = label(member)
  removing.close()
  void run(async () => {
    await family.removeMember(member.userId)
    emit('removed', name)
  }, 'remove them')
}
</script>

<!--
  `Popup — Manage Members`, or `Popup — Verify Members` for a plain member: everyone in the family. Anyone can verify another member here, since that
  is what lets them read what that member wrote; admins also give out the key, remove and invite.
  A member's row opens their admin role.
-->
<template>
  <OraModalSheet
    :title="family.isAdmin ? 'Manage members' : 'Verify members'"
    overline="Family"
    :covered="verify.isOpen || manage.isOpen || removing.isOpen"
    :receded="verify.isOpen || manage.isOpen"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-3 px-7 pt-2 pb-6">
      <div class="flex flex-col gap-0.5">
        <h3 class="text-title-large font-semibold">
          {{ count }} {{ count === 1 ? 'member' : 'members' }}
        </h3>
        <p class="text-body-medium text-on-surface-variant">
          {{
            family.isAdmin
              ? 'Compare safety numbers in person before you trust a member.'
              : 'What a member wrote stays hidden until you verify them. Compare safety numbers in person or on a call you trust.'
          }}
        </p>
      </div>
      <OraButton
        v-if="family.isAdmin && waiting.length"
        variant="tonal"
        size="s"
        class="self-start"
        :disabled="busy"
        @click="grant"
      >
        {{ busy ? 'Giving…' : `Give key to ${waiting.length} waiting` }}
      </OraButton>
      <p
        v-if="message"
        :role="failed ? 'alert' : 'status'"
        class="text-body-medium"
        :class="failed ? 'text-error' : 'text-on-surface-variant'"
      >
        {{ message }}
      </p>
      <ul aria-label="Family members" class="flex flex-col gap-2">
        <li
          v-for="member in family.members"
          :key="member.userId"
          class="flex items-center gap-3 rounded-corner-xl bg-surface-container-lowest px-4 py-3"
        >
          <component
            :is="canManage(member) ? 'button' : 'span'"
            :type="canManage(member) ? 'button' : undefined"
            :aria-haspopup="canManage(member) ? 'dialog' : undefined"
            class="flex min-w-0 flex-1 items-center gap-3 rounded-corner-md text-left"
            :class="canManage(member) && 'state-layer focus-ring cursor-pointer'"
            @click="canManage(member) && manage.open(member)"
          >
            <OraAvatar size="md" :initials="label(member).charAt(0)" :src="member.avatar" />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate text-title-medium font-medium">
                {{ label(member)
                }}<span v-if="isMe(member)" class="text-on-surface-variant"> (you)</span>
              </span>
              <span class="text-body-small text-on-surface-variant">
                {{ member.role }}
                <template v-if="member.keyStatus === 'pending'">
                  · Waiting for the family key
                </template>
                <template v-else-if="member.name.state === 'unverified'">
                  · Name not verified
                </template>
              </span>
            </span>
          </component>
          <OraButton
            v-if="!isMe(member)"
            :variant="needsVerifying(member) ? 'tonal' : 'text'"
            size="s"
            aria-haspopup="dialog"
            @click="verify.open(member)"
          >
            Verify
          </OraButton>
          <!-- Greyed out on those who cannot be removed: the owner, and the user themself. -->
          <OraIconButton
            v-if="family.isAdmin"
            :label="`Remove ${label(member)}`"
            variant="filled"
            size="xs"
            :disabled="!canManage(member) || busy"
            :class="canManage(member) && 'bg-error! text-on-error!'"
            aria-haspopup="dialog"
            @click="removing.open(member)"
          >
            <IconClose />
          </OraIconButton>
        </li>
      </ul>
    </div>

    <template #footer>
      <!-- Only admins invite; the server would refuse anyone else. -->
      <footer v-if="family.isAdmin" class="flex justify-end px-6 pt-2 pb-6">
        <OraFab
          label="Member"
          color="primary"
          extended
          aria-haspopup="dialog"
          @click="emit('invite')"
        >
          <IconPlus />
        </OraFab>
      </footer>
    </template>

    <OraOverlay>
      <ManageMemberSheet
        v-if="manage.isOpen && manage.payload"
        :member="manage.payload"
        @close="manage.close()"
        @removed="emit('removed', $event)"
      />
    </OraOverlay>
    <OraOverlay>
      <MemberVerifySheet
        v-if="verify.isOpen && verify.payload"
        :user-id="verify.payload.userId"
        :name="label(verify.payload)"
        @close="verify.close()"
        @verified="family.refreshMembers().catch(() => undefined)"
      />
    </OraOverlay>
    <OraOverlay>
      <RemoveMemberDialog
        v-if="removing.isOpen && removing.payload"
        :name="label(removing.payload)"
        @close="removing.close()"
        @confirm="remove(removing.payload)"
      />
    </OraOverlay>
  </OraModalSheet>
</template>
