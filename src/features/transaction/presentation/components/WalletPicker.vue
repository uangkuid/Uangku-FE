<script setup lang="ts">
import { useId } from 'vue'
import IconSnooze from '@/core/designsystem/icons/IconSnooze.vue'
import OraChip from '@/core/designsystem/chip/OraChip.vue'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import type { Wallet } from '@/core/model'

defineProps<{
  label: string
  wallets: (Pick<Wallet, 'name' | 'family'> & { id: string })[]
  /** How the wallets are coming along. Those that did arrive can be picked meanwhile. */
  status?: 'loading' | 'ready' | 'error'
}>()

defineEmits<{ retry: [] }>()

/** Id of the picked wallet. */
const picked = defineModel<string>({ required: true })

const labelId = useId()
</script>

<template>
  <div class="flex flex-col gap-2.5">
    <span :id="labelId" class="text-title-small font-semibold">{{ label }}</span>
    <!-- Every wallet is asleep (or cannot be opened): none can take a transaction. -->
    <div
      v-if="!wallets.length && (!status || status === 'ready')"
      class="flex items-center gap-3 rounded-corner-xl bg-surface-container-lowest px-4 py-3"
    >
      <span
        aria-hidden="true"
        class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-container-highest text-on-surface-variant"
      >
        <IconSnooze class="size-5" />
      </span>
      <div class="flex flex-col">
        <span class="text-title-small font-semibold">All your wallets are asleep</span>
        <span class="text-body-small text-on-surface-variant">
          Wake one up to record a transaction.
        </span>
      </div>
    </div>
    <div
      v-else-if="wallets.length"
      role="group"
      :aria-labelledby="labelId"
      class="flex flex-wrap gap-2"
    >
      <OraChip
        v-for="wallet in wallets"
        :key="wallet.id"
        :selected="wallet.id === picked"
        @click="picked = wallet.id"
      >
        {{ wallet.name }}
        <FamilyIcon v-if="wallet.family" />
      </OraChip>
    </div>
    <div
      v-if="status === 'loading'"
      class="flex min-h-14 items-center rounded-corner-xl bg-surface-container-lowest px-4 py-2"
    >
      <OraLoadingIndicator :label="`Loading ${label.toLowerCase()}`" :size="32" />
    </div>
    <div
      v-else-if="status === 'error'"
      class="flex min-h-14 items-center gap-3 rounded-corner-xl bg-surface-container-lowest px-4 py-2"
    >
      <span role="alert" class="flex-1 text-body-medium text-on-surface-variant">
        {{ wallets.length ? "Couldn't load all your wallets" : "Couldn't load wallets" }}
      </span>
      <OraButton variant="tonal" size="s" @click="$emit('retry')">Retry</OraButton>
    </div>
  </div>
</template>
