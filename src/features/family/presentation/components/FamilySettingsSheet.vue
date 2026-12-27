<script setup lang="ts">
import { computed, ref } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraDialog from '@/core/designsystem/dialog/OraDialog.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import IconFamily from '@/core/designsystem/icons/IconFamily.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import IconLogout from '@/core/designsystem/icons/IconLogout.vue'
import IconPencil from '@/core/designsystem/icons/IconPencil.vue'
import IconRefresh from '@/core/designsystem/icons/IconRefresh.vue'
import IconShieldCheck from '@/core/designsystem/icons/IconShieldCheck.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import RenameFamilySheet from '@/features/family/presentation/components/RenameFamilySheet.vue'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { useFamilyStore } from '@/features/family/presentation/stores/family'

const emit = defineEmits<{
  close: []
  /** The admin asked to rotate the family key. */
  rotate: []
  /** The list of members was asked for. */
  members: []
}>()

const family = useFamilyStore()
/** Renaming, the keys and the members need the family open; leaving does not. */
const manageable = computed(() => family.isAdmin && family.status === 'ready')
const currentName = computed(() => {
  const current = family.details?.name
  return current?.state === 'shown' ? current.text : ''
})
const renaming = useOverlay()
const renamed = ref(false)
/** Which of the two steps that cannot be undone is being confirmed. */
const asking = useOverlay<'secret' | 'leave'>()
const busy = ref(false)
const failure = ref('')

async function run(step: () => Promise<void>, whatFailed: string) {
  if (busy.value) return
  busy.value = true
  failure.value = ''
  renamed.value = false
  try {
    await step()
  } catch (error) {
    failure.value = familyErrorCopy(error, whatFailed)
  } finally {
    busy.value = false
  }
}

function openRename() {
  renamed.value = false
  renaming.open()
}

async function replaceSecret() {
  asking.close()
  await run(async () => {
    await family.changeSecretKey()
  }, 'replace the Family Secret Key')
  // Its kit opens once no sheet is in the way; a key that was taken is shown even after a failure.
  if (family.secretWaiting) emit('close')
}

function leave() {
  asking.close()
  void run(async () => {
    await family.leave()
    emit('close')
  }, 'leave the family')
}
</script>

<!--
  `Popup — Edit Family` (admins) and `Popup — Family Settings`. Both lead to the member list: members
  go there to verify, since that is what lets them read what someone wrote.
-->
<template>
  <OraModalSheet
    :title="family.isAdmin ? 'Edit family' : 'Family settings'"
    overline="Family"
    :covered="asking.isOpen || renaming.isOpen"
    :receded="renaming.isOpen"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-4 px-7 pt-2 pb-6">
      <OraList v-if="family.status === 'ready'">
        <OraListItem
          v-if="manageable"
          as="button"
          class="w-full"
          :disabled="busy"
          @click="openRename"
        >
          <template #leading><IconPencil class="size-6 text-on-surface-variant" /></template>
          <template #headline>Family name</template>
          <template v-if="currentName" #supporting>{{ currentName }}</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
        <OraListItem as="button" class="w-full" :disabled="busy" @click="emit('members')">
          <template #leading>
            <component
              :is="family.isAdmin ? IconFamily : IconShieldCheck"
              class="size-6 text-on-surface-variant"
            />
          </template>
          <template #headline>{{ family.isAdmin ? 'Manage members' : 'Verify members' }}</template>
          <template v-if="!family.isAdmin" #supporting>To read what others wrote</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <OraList v-if="manageable">
        <OraListItem as="button" class="w-full" :disabled="busy" @click="emit('rotate')">
          <template #leading><IconRefresh class="size-6 text-on-surface-variant" /></template>
          <template #headline>Rotate family key</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
        <OraListItem as="button" class="w-full" :disabled="busy" @click="asking.open('secret')">
          <template #leading><IconKey class="size-6 text-on-surface-variant" /></template>
          <template #headline>New Family Secret Key</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <OraList>
        <OraListItem
          as="button"
          class="w-full text-error"
          :disabled="busy"
          @click="asking.open('leave')"
        >
          <template #leading><IconLogout class="size-6" /></template>
          <template #headline>Leave family</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <p v-if="renamed" role="status" class="text-body-medium">The family was renamed.</p>
      <p v-if="busy" role="status" class="text-body-medium text-on-surface-variant">Working…</p>
      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>
    </div>

    <OraOverlay>
      <RenameFamilySheet
        v-if="renaming.isOpen"
        @renamed="renamed = true"
        @close="renaming.close()"
      />
    </OraOverlay>
    <OraOverlay>
      <OraDialog
        v-if="asking.isOpen && asking.payload === 'secret'"
        title="New Family Secret Key?"
        @close="asking.close()"
      >
        The current Family Secret Key stops working. Everyone who keeps one needs the new one.
        <template #actions>
          <OraButton variant="outlined" @click="asking.close()">Cancel</OraButton>
          <OraButton @click="replaceSecret">Make new key</OraButton>
        </template>
      </OraDialog>
      <OraDialog v-else-if="asking.isOpen" title="Leave family?" @close="asking.close()">
        You lose access to the family and its wallets. You need a new invitation to come back. A
        family can't be deleted.
        <template #actions>
          <OraButton variant="outlined" @click="asking.close()">Cancel</OraButton>
          <OraButton class="bg-error! text-on-error!" @click="leave">Leave</OraButton>
        </template>
      </OraDialog>
    </OraOverlay>
  </OraModalSheet>
</template>
