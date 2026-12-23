<script setup lang="ts">
import { computed, ref } from 'vue'
import OraAvatar from '@/core/designsystem/avatar/OraAvatar.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import type { FamilyMember } from '@/features/family/domain/model/familyMembers'
import ManageMemberSheet from '@/features/family/presentation/components/ManageMemberSheet.vue'
import MemberVerifySheet from '@/features/family/presentation/components/MemberVerifySheet.vue'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { sealedNameText } from '@/features/family/presentation/memberName'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import { useSessionStore } from '@/core/session/sessionStore'

const emit = defineEmits<{
  /** A member was taken out of the family. */
  removed: [name: string]
}>()

const family = useFamilyStore()
const session = useSessionStore()
const verify = useOverlay()
const checking = ref<FamilyMember | null>(null)
const busy = ref(false)
const message = ref('')
const failed = ref(false)

const label = (member: FamilyMember) => sealedNameText(member.name, 'Family member')
const isMe = (member: FamilyMember) => member.userId === session.user?.id
/** Anyone else can be verified, whatever their name says: it is their keys that are compared. */
const canVerify = (member: FamilyMember) => !isMe(member)
/** Someone whose keys matter right now: they wait for the key, or their name could not be trusted. */
const needsVerifying = (member: FamilyMember) =>
  member.keyStatus === 'pending' || member.name.state === 'unverified'
/** Admins manage everyone but the owner and themself (they leave from the family's settings). */
const canManage = (member: FamilyMember) =>
  family.isAdmin && !isMe(member) && member.role !== 'Owner'
const manage = useOverlay()
const managing = ref<FamilyMember | null>(null)

function openManage(member: FamilyMember) {
  managing.value = member
  manage.open()
}

const waiting = computed(() => family.members.filter((member) => member.keyStatus === 'pending'))

function open(member: FamilyMember) {
  checking.value = member
  verify.open()
}

async function grant() {
  if (busy.value) return
  busy.value = true
  message.value = ''
  failed.value = false
  try {
    const given = await family.grantPending()
    message.value = given
      ? `Gave the family key to ${given} ${given === 1 ? 'member' : 'members'}.`
      : 'No one could be given the key yet. Verify their safety number first.'
  } catch (error) {
    failed.value = true
    message.value = familyErrorCopy(error, 'give the family key')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section aria-labelledby="members-title" class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-col gap-0.5">
        <h2 id="members-title" class="text-title-large font-semibold">Members</h2>
        <span class="text-body-medium text-on-surface-variant">
          Compare safety numbers in person before you trust a member.
        </span>
      </div>
      <OraButton
        v-if="family.isAdmin && waiting.length"
        variant="tonal"
        size="s"
        :disabled="busy"
        @click="grant"
      >
        {{ busy ? 'Giving…' : `Give key to ${waiting.length} waiting` }}
      </OraButton>
    </div>
    <p
      v-if="message"
      :role="failed ? 'alert' : 'status'"
      class="text-body-medium"
      :class="failed ? 'text-error' : 'text-on-surface-variant'"
    >
      {{ message }}
    </p>
    <ul class="flex flex-col gap-2">
      <li
        v-for="member in family.members"
        :key="member.userId"
        class="flex items-center gap-3 rounded-corner-xl bg-surface-container-low px-4 py-3"
      >
        <OraAvatar size="md" :initials="label(member).charAt(0)" :src="member.avatar" />
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-title-medium font-medium">
            {{ label(member)
            }}<span v-if="isMe(member)" class="text-on-surface-variant"> (you)</span>
          </span>
          <span class="text-body-small text-on-surface-variant">
            {{ member.role }}
            <template v-if="member.keyStatus === 'pending'"> · Waiting for the family key</template>
            <template v-else-if="member.name.state === 'unverified'"> · Name not verified</template>
          </span>
        </span>
        <OraButton
          v-if="canVerify(member)"
          :variant="needsVerifying(member) ? 'tonal' : 'text'"
          size="s"
          @click="open(member)"
        >
          Verify
        </OraButton>
        <OraButton v-if="canManage(member)" variant="text" size="s" @click="openManage(member)">
          Manage
        </OraButton>
      </li>
    </ul>
  </section>

  <OraOverlay>
    <ManageMemberSheet
      v-if="manage.isOpen && managing"
      :member="managing"
      @close="manage.close()"
      @removed="emit('removed', $event)"
    />
  </OraOverlay>
  <OraOverlay>
    <MemberVerifySheet
      v-if="verify.isOpen && checking"
      :user-id="checking.userId"
      :name="label(checking)"
      @close="verify.close()"
      @verified="family.refreshMembers().catch(() => undefined)"
    />
  </OraOverlay>
</template>
