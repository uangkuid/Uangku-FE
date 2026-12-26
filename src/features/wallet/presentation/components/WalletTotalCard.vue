<script setup lang="ts">
import { computed } from 'vue'
import ShapeScallop from '@/core/designsystem/shapes/ShapeScallop.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import type { UnsyncedCount, WalletAccount } from '@/features/wallet/presentation/walletAccount'
import { formatRupiah } from '@/core/common/rupiah'
import { unsyncedText } from '@/features/transaction/presentation/queuedRows'

const props = defineProps<{
  wallets: WalletAccount[]
  /** How many transactions the total counts that only this device has. */
  unsynced?: UnsyncedCount
}>()

function sum(wallets: WalletAccount[]) {
  return wallets.reduce((total, wallet) => total + wallet.balance, 0)
}

const total = computed(() => sum(props.wallets))
/** A wallet that does not open counts as nothing: the total then says it is not all of it. */
const partial = computed(() => props.wallets.some((wallet) => wallet.unreadable))
// An account that has not joined a family shows only its personal wallets.
const groups = computed(() =>
  [
    { name: 'Personal', wallets: props.wallets.filter((wallet) => !wallet.family) },
    { name: 'Family', wallets: props.wallets.filter((wallet) => wallet.family) },
  ]
    .filter(({ name, wallets }) => name === 'Personal' || wallets.length)
    .map(({ name, wallets }) => {
      const balance = sum(wallets)
      return {
        name,
        count: wallets.length,
        balance,
        percent: total.value ? Math.round((balance / total.value) * 100) : 0,
      }
    }),
)
const shares = computed(() =>
  total.value
    ? groups.value.map((group) => `${group.name} ${group.percent} percent`).join(', ')
    : 'No balance yet',
)
</script>

<template>
  <OraCard
    variant="primary"
    class="relative flex-row! flex-wrap items-end justify-between gap-6 overflow-hidden p-7 max-sm:gap-4 max-sm:p-5"
    aria-labelledby="total-title"
  >
    <ShapeScallop class="absolute -bottom-37.5 -left-20 size-75 opacity-16" />
    <div class="relative flex flex-col gap-1">
      <h2 id="total-title" class="text-[15px] leading-5 font-medium opacity-90">
        {{ partial ? 'Partial balance' : 'Total balance' }}
      </h2>
      <span
        class="font-display text-headline-large font-bold tracking-[-1px] tabular-nums sm:text-[48px] sm:leading-14"
      >
        {{ formatRupiah(total) }}
      </span>
      <p v-if="unsyncedText(unsynced)" class="text-body-medium">{{ unsyncedText(unsynced) }}</p>
    </div>
    <div class="relative flex flex-[0_1_460px] flex-col gap-3">
      <div role="img" :aria-label="shares" class="flex h-4 gap-1">
        <!-- Nothing to share yet: an empty track. -->
        <div v-if="!total" class="flex-1 rounded-corner-sm bg-surface-container-lowest/30"></div>
        <template v-else>
          <div
            class="min-w-2 rounded-l-corner-sm bg-surface-container-lowest"
            :class="groups.length > 1 ? 'rounded-r-corner-xs' : 'rounded-r-corner-sm'"
            :style="{ flex: `${groups[0]!.percent} 1 0` }"
          ></div>
          <div
            v-if="groups.length > 1"
            class="min-w-2 rounded-l-corner-xs rounded-r-corner-sm bg-tertiary-container"
            :style="{ flex: `${groups[1]!.percent} 1 0` }"
          ></div>
        </template>
      </div>
      <dl class="flex justify-between gap-4 tabular-nums">
        <div
          v-for="group in groups"
          :key="group.name"
          class="flex flex-col"
          :class="groups.length > 1 && 'last:text-right'"
        >
          <dt class="text-body-small opacity-90">{{ group.name }} · {{ group.count }}</dt>
          <dd class="text-[18px] leading-6.5 font-bold">{{ formatRupiah(group.balance) }}</dd>
        </div>
      </dl>
    </div>
  </OraCard>
</template>
