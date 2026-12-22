<script setup lang="ts">
import { computed, ref } from 'vue'
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraSearchField from '@/core/designsystem/search-field/OraSearchField.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import OraAvatar from '@/core/designsystem/avatar/OraAvatar.vue'
import type { WalletPerson } from '@/features/wallet/presentation/walletPerson'

const props = defineProps<{
  walletName: string
  /** Family members who are not on the wallet yet. */
  candidates: WalletPerson[]
  /** The picked ones are on their way to the backend. */
  saving?: boolean
  /** Why adding failed. */
  failure?: string
}>()

const emit = defineEmits<{
  close: []
  add: [userIds: string[]]
}>()

const search = ref('')
const picked = ref<string[]>([])

const shown = computed(() => {
  const query = search.value.trim().toLowerCase()
  return props.candidates.filter((candidate) => candidate.name.toLowerCase().includes(query))
})
/** Those still to be added: a failure partway leaves some of the picked ones on the wallet. */
const chosen = computed(() =>
  picked.value.filter((id) => props.candidates.some((candidate) => candidate.id === id)),
)

function toggle(id: string) {
  if (props.saving) return
  picked.value = picked.value.includes(id)
    ? picked.value.filter((other) => other !== id)
    : [...picked.value, id]
}

function add() {
  if (chosen.value.length && !props.saving) emit('add', chosen.value)
}
</script>

<template>
  <OraModalSheet title="Add Member" :overline="walletName" @close="emit('close')">
    <div class="flex flex-col gap-3 px-7 pt-1 pb-4">
      <p class="text-body-medium text-on-surface-variant">
        Pick people from your family to share
        <strong class="font-semibold text-on-surface">{{ walletName }}</strong> with.
      </p>
      <OraSearchField
        v-model="search"
        label="Search members by name"
        placeholder="Search"
        autocomplete="off"
        data-autofocus
      />
      <OraList role="listbox" aria-multiselectable="true" aria-label="Family members">
        <li
          v-for="candidate in shown"
          :key="candidate.id"
          role="option"
          :aria-selected="picked.includes(candidate.id)"
          tabindex="0"
          class="state-layer focus-ring transition-morph flex cursor-pointer items-center gap-3.5 rounded-list-inner px-4 py-3.5 first:rounded-t-list-outer last:rounded-b-list-outer"
          :class="
            picked.includes(candidate.id)
              ? 'rounded-list-outer bg-secondary-container inset-ring-2 inset-ring-primary'
              : 'bg-surface-container-high'
          "
          @click="toggle(candidate.id)"
          @keydown.space.prevent="toggle(candidate.id)"
          @keydown.enter.prevent="toggle(candidate.id)"
        >
          <OraAvatar size="md" :initials="candidate.name.charAt(0)" :src="candidate.avatar" />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="truncate text-body-large font-semibold">{{ candidate.name }}</span>
            <span class="text-body-medium text-on-surface-variant">{{ candidate.detail }}</span>
          </span>
          <span
            aria-hidden="true"
            class="flex size-7 flex-none items-center justify-center rounded-full border-2 [transition:scale_var(--motion-fast-spatial),background-color_var(--motion-fast-effects)]"
            :class="
              picked.includes(candidate.id)
                ? 'scale-108 border-primary bg-primary text-on-primary'
                : 'border-outline'
            "
          >
            <IconCheck v-if="picked.includes(candidate.id)" class="size-4" stroke-width="3" />
          </span>
        </li>
      </OraList>
      <p
        v-if="!shown.length"
        class="rounded-list-outer bg-surface-container p-6 text-center text-body-medium text-on-surface-variant"
      >
        {{
          candidates.length
            ? `No family member matches “${search}”.`
            : 'Everyone in your family is on this wallet.'
        }}
      </p>
      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>
    </div>

    <template #footer>
      <footer class="flex gap-3 border-t border-outline-variant px-7 pt-4 pb-6">
        <OraButton
          variant="outlined"
          size="m"
          class="flex-1! border-primary!"
          @click="emit('close')"
        >
          Cancel
        </OraButton>
        <OraButton
          size="m"
          class="flex-1!"
          :disabled="!chosen.length || saving"
          :aria-busy="saving"
          @click="add"
        >
          {{ saving ? 'Adding…' : chosen.length ? `Add ${chosen.length}` : 'Add' }}
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
