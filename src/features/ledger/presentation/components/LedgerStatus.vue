<script setup lang="ts">
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { formatDigits } from '@/core/common/rupiah'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import IconTransactions from '@/core/designsystem/icons/IconTransactions.vue'
import IconWarningFilled from '@/core/designsystem/icons/IconWarningFilled.vue'
import OraLinearProgress from '@/core/designsystem/linear-progress/OraLinearProgress.vue'
import type { OpeningProgress } from '@/features/transaction/presentation/stores/transactions'

defineProps<{
  failed: boolean
  progress: OpeningProgress | null
}>()

defineEmits<{ retry: [] }>()

const copies = useSavedCopiesStore()
</script>

<!-- What stands in for the ledger while it is put together, which can take long, or when it cannot be. -->
<template>
  <section
    class="flex min-h-100 flex-col items-center justify-center gap-5 rounded-card bg-surface-container-low px-7 py-16 text-center max-sm:min-h-85"
  >
    <span
      aria-hidden="true"
      class="flex size-16 items-center justify-center rounded-full"
      :class="
        failed ? 'bg-error-container text-error' : 'bg-primary-container text-on-primary-container'
      "
    >
      <IconWarningFilled v-if="failed" />
      <IconTransactions v-else />
    </span>
    <div v-if="failed" role="alert" class="flex flex-col gap-1">
      <p class="text-title-large font-medium">We couldn't load your ledger</p>
      <p class="text-body-medium text-on-surface-variant">
        {{ copies.missingText('Check your connection, then try again.') }}
      </p>
    </div>
    <div v-else class="flex flex-col gap-1">
      <p class="text-title-large font-medium">Opening your transactions</p>
      <p class="max-w-100 text-body-medium text-on-surface-variant">
        Your ledger is put together on this device, so a long history can take a moment.
      </p>
    </div>
    <OraButton v-if="failed" @click="$emit('retry')">Try again</OraButton>
    <div v-else class="flex w-full max-w-100 flex-col gap-2">
      <OraLinearProgress
        label="Opening your transactions"
        :value="progress?.total ? progress.opened : undefined"
        :max="progress?.total || undefined"
        :thickness="8"
        track-class="bg-surface-container-highest"
      />
      <p class="min-h-4 text-label-medium tabular-nums">
        <template v-if="progress?.total">
          {{ formatDigits(progress.opened) }} of {{ formatDigits(progress.total) }}
        </template>
      </p>
    </div>
  </section>
</template>
