<script setup lang="ts">
import { computed, useId } from 'vue'
import IconFamily from '@/core/designsystem/icons/IconFamily.vue'
import IconSnooze from '@/core/designsystem/icons/IconSnooze.vue'
import OraChip from '@/core/designsystem/chip/OraChip.vue'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import type { Wallet } from '@/core/model'

const props = defineProps<{
  label: string
  wallets: Pick<Wallet, 'name' | 'family'>[]
  /** Warns who else will see the transaction when a family wallet is picked. */
  familyName?: string
  /** How the wallets are coming along; the chips show once they are `ready`. */
  status?: 'idle' | 'loading' | 'ready' | 'error'
}>()

defineEmits<{ retry: [] }>()

/** Name of the picked wallet. */
const picked = defineModel<string>({ required: true })

const labelId = useId()
const shared = computed(() =>
  props.wallets.some((wallet) => wallet.name === picked.value && wallet.family),
)
</script>

<template>
  <div class="flex flex-col gap-2.5">
    <span :id="labelId" class="text-title-small font-semibold">{{ label }}</span>
    <div
      v-if="status && status !== 'ready'"
      class="flex min-h-14 items-center gap-3 rounded-corner-xl bg-surface-container-lowest px-4 py-2"
    >
      <template v-if="status === 'error'">
        <span role="alert" class="flex-1 text-body-medium text-on-surface-variant">
          Couldn't load wallets
        </span>
        <OraButton variant="tonal" size="s" @click="$emit('retry')">Retry</OraButton>
      </template>
      <OraLoadingIndicator v-else :label="`Loading ${label.toLowerCase()}`" :size="32" />
    </div>
    <!-- Every wallet is asleep (or cannot be opened): none can take a transaction. -->
    <div
      v-else-if="!wallets.length"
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
    <div v-else role="group" :aria-labelledby="labelId" class="flex flex-wrap gap-2">
      <OraChip
        v-for="wallet in wallets"
        :key="wallet.name"
        :selected="wallet.name === picked"
        @click="picked = wallet.name"
      >
        {{ wallet.name }}
        <FamilyIcon v-if="wallet.family" />
      </OraChip>
    </div>
    <span
      v-if="familyName && shared"
      class="flex items-center gap-2 rounded-corner-lg bg-tertiary-container px-3.5 py-2.5 text-body-small font-medium text-on-tertiary-container"
    >
      <IconFamily class="size-4 flex-none" stroke-width="2" />
      Family wallet — {{ familyName }} members will see this transaction.
    </span>
  </div>
</template>
