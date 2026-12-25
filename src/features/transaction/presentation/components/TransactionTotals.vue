<script setup lang="ts">
import { computed } from 'vue'
import { formatRupiah } from '@/core/common/rupiah'
import {
  counted,
  uncountedText,
  type TransactionEntry,
} from '@/features/transaction/presentation/transactionEntry'

const props = defineProps<{
  entries: Pick<TransactionEntry, 'amount' | 'transfer' | 'unreadable'>[]
}>()

const totalled = computed(() => counted(props.entries))

const income = computed(() =>
  totalled.value.reduce((sum, entry) => sum + Math.max(entry.amount, 0), 0),
)
const spending = computed(() =>
  totalled.value.reduce((sum, entry) => sum - Math.min(entry.amount, 0), 0),
)
const uncounted = computed(() => uncountedText(totalled.value))
</script>

<!-- What came in and went out over the listed transactions. -->
<template>
  <div class="flex flex-wrap items-center gap-2 text-label-large tabular-nums">
    <span
      class="inline-flex h-10 items-center gap-2 rounded-full bg-success-container px-4 text-on-success-container"
    >
      In <b>{{ formatRupiah(income) }}</b>
    </span>
    <span
      class="inline-flex h-10 items-center gap-2 rounded-corner-md bg-error-container px-4 text-on-error-container"
    >
      Out <b>{{ formatRupiah(spending) }}</b>
    </span>
    <span v-if="uncounted" class="text-body-small text-on-surface-variant">{{ uncounted }}</span>
  </div>
</template>
