<script setup lang="ts">
import { computed, ref } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraDialog from '@/core/designsystem/dialog/OraDialog.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import IconCloseCircle from '@/core/designsystem/icons/IconCloseCircle.vue'
import IconShield from '@/core/designsystem/icons/IconShield.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import type { FamilyMember } from '@/features/family/domain/model/familyMembers'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { sealedNameText } from '@/features/family/presentation/memberName'
import { useFamilyStore } from '@/features/family/presentation/stores/family'

const props = defineProps<{
  /** Never the owner, nor the user themself. */
  member: FamilyMember
}>()

const emit = defineEmits<{
  close: []
  /** They are out of the family; the key should be rotated now. */
  removed: [name: string]
}>()

const family = useFamilyStore()
const name = computed(() => sealedNameText(props.member.name, 'Family member'))
const admin = computed(() => props.member.role === 'Admin')
/** Asks before removing them. */
const removing = useOverlay()
const busy = ref(false)
const failure = ref('')

async function run(step: () => Promise<void>, whatFailed: string) {
  if (busy.value) return
  busy.value = true
  failure.value = ''
  try {
    await step()
  } catch (error) {
    failure.value = familyErrorCopy(error, whatFailed)
  } finally {
    busy.value = false
  }
}

function toggleAdmin() {
  const { userId } = props.member
  void run(
    async () => {
      await family.setAdmin(userId, !admin.value)
      emit('close')
    },
    admin.value ? 'remove them as admin' : 'make them an admin',
  )
}

function remove() {
  const removed = name.value
  removing.close()
  void run(async () => {
    await family.removeMember(props.member.userId)
    emit('close')
    emit('removed', removed)
  }, 'remove them')
}
</script>

<template>
  <OraModalSheet
    :title="name"
    overline="Family member"
    :covered="removing.isOpen"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-4 px-7 pt-2 pb-6">
      <OraList>
        <OraListItem as="button" class="w-full" :disabled="busy" @click="toggleAdmin">
          <template #leading><IconShield class="size-6 text-on-surface-variant" /></template>
          <template #headline>{{ admin ? 'Remove admin role' : 'Make admin' }}</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <OraList>
        <OraListItem
          as="button"
          class="w-full text-error"
          :disabled="busy"
          @click="removing.open()"
        >
          <template #leading><IconCloseCircle class="size-6" /></template>
          <template #headline>Remove from family</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <p v-if="busy" role="status" class="text-body-medium text-on-surface-variant">Working…</p>
      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>
    </div>

    <OraOverlay>
      <OraDialog v-if="removing.isOpen" title="Remove from family?" @close="removing.close()">
        {{ name }} loses access to the family and its wallets. What they already read stays with
        them; rotate the family key next to protect what comes after.
        <template #actions>
          <OraButton variant="outlined" @click="removing.close()">Cancel</OraButton>
          <OraButton class="bg-error! text-on-error!" @click="remove">Remove</OraButton>
        </template>
      </OraDialog>
    </OraOverlay>
  </OraModalSheet>
</template>
