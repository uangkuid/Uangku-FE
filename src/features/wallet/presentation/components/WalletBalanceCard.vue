<script setup lang="ts">
import IconEye from '@/core/designsystem/icons/IconEye.vue'
import ShapeBurst from '@/core/designsystem/shapes/ShapeBurst.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraMaskedAmount from '@/core/designsystem/masked-amount/OraMaskedAmount.vue'
import { formatRupiah, formatSignedRupiah } from '@/core/common/rupiah'
import type { UnsyncedCount } from '@/features/wallet/presentation/walletAccount'
import { unsyncedText } from '@/features/transaction/presentation/queuedRows'

defineProps<{
  /** Null when the wallet does not open on this device. */
  balance: number | null
  /** How many transactions the balance counts that only this device has. */
  unsynced?: UnsyncedCount
  /** This month's; null while they are not known. */
  income: number | null
  spending: number | null
}>()

/** Hides the amounts from onlookers. */
const hidden = defineModel<boolean>('hidden', { required: true })

const signed = (amount: number) => (amount ? formatSignedRupiah(amount) : formatRupiah(0))
</script>

<template>
  <section
    aria-label="Balance"
    class="relative flex flex-wrap items-end gap-6 overflow-hidden rounded-card bg-primary-container px-8 py-7 text-on-primary-container max-sm:gap-4 max-sm:p-5"
  >
    <ShapeBurst class="absolute -top-22.5 -right-15 size-65 text-inverse-primary opacity-45" />
    <div class="relative flex flex-[1_1_280px] flex-col gap-1">
      <span class="text-title-small font-semibold">Balance</span>
      <span v-if="balance === null" class="text-body-large">Can't be opened on this device</span>
      <div v-else class="flex flex-wrap items-center gap-3">
        <OraMaskedAmount
          class="font-display text-headline-large font-bold tracking-[-0.5px] tabular-nums sm:text-display-medium sm:font-bold"
          :value="formatRupiah(balance)"
          mask="Rp ••••••"
          :masked="hidden"
        />
        <OraIconButton
          :label="hidden ? 'Show balance' : 'Hide balance'"
          :selected="hidden"
          class="bg-on-primary-container/10 text-on-primary-container!"
          @click="hidden = !hidden"
        >
          <IconEye :off="hidden" />
        </OraIconButton>
      </div>
      <p v-if="balance !== null && unsyncedText(unsynced)" class="text-body-medium">
        {{ unsyncedText(unsynced) }}
      </p>
    </div>
    <dl
      class="relative flex flex-wrap gap-2 text-on-surface max-sm:grid max-sm:w-full max-sm:grid-cols-2"
    >
      <div
        class="flex min-w-38 flex-col gap-0.5 rounded-corner-lg-inc bg-surface-container-lowest px-4 py-3 max-sm:min-w-0 max-sm:px-3.5"
      >
        <dt class="text-label-medium text-on-surface-variant">In this month</dt>
        <dd class="text-title-medium font-semibold text-success tabular-nums">
          <span v-if="income === null">–</span>
          <OraMaskedAmount
            v-else
            class="block"
            :value="signed(income)"
            mask="••••••"
            :masked="hidden"
          />
        </dd>
      </div>
      <div
        class="flex min-w-38 flex-col gap-0.5 rounded-corner-md bg-surface-container-lowest px-4 py-3 max-sm:min-w-0 max-sm:px-3.5"
      >
        <dt class="text-label-medium text-on-surface-variant">Out this month</dt>
        <dd class="text-title-medium font-semibold text-error tabular-nums">
          <span v-if="spending === null">–</span>
          <OraMaskedAmount
            v-else
            class="block"
            :value="signed(-spending)"
            mask="••••••"
            :masked="hidden"
          />
        </dd>
      </div>
    </dl>
  </section>
</template>
