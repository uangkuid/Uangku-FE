<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import IconEye from '@/core/designsystem/icons/IconEye.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraMaskedAmount from '@/core/designsystem/masked-amount/OraMaskedAmount.vue'
import OraTag from '@/core/designsystem/tag/OraTag.vue'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import type { Wallet } from '@/core/model'
import { formatRupiah, formatSignedRupiah } from '@/core/common/rupiah'
import type { UnsyncedCount } from '@/features/wallet/presentation/walletAccount'
import { unsyncedText } from '@/features/transaction/presentation/queuedRows'

defineProps<{
  /** Null while the wallets are not read yet, or could not be. */
  total: number | null
  /** The total leaves out wallets that did not open. */
  partial?: boolean
  /** How many transactions the total counts that only this device has. */
  unsynced?: UnsyncedCount
  /** What the month added or took. Null when that is not known, or nothing was recorded: no tag. */
  monthlyChange: number | null
  /** The wallets previewed on the card. */
  wallets: (Wallet & { id: string })[]
  /** Null while the wallets are not read yet, or could not be. */
  walletCount: number | null
  /** The wallets could not be read: the card offers a Retry in place of the tiles. */
  failed?: boolean
}>()

/** `addWallet`: a tile at the end of the previewed wallets, for an account that has only its first one. */
defineEmits<{ addWallet: []; retry: [] }>()

const isPhone = useIsPhone()

/** Hides the total and the wallet balances from onlookers. */
const hidden = ref(false)
</script>

<!--
  The total and a few wallets. On a phone it drops the card and heads the screen, with the `actions`
  slot at the end of its first lines.
-->
<template>
  <OraCard
    variant="primary"
    class="relative gap-6 overflow-hidden p-5 max-sm:gap-4 max-sm:overflow-visible max-sm:rounded-none max-sm:bg-transparent! max-sm:p-0 max-sm:text-on-surface! sm:p-7"
    aria-labelledby="balance-title"
  >
    <!-- The origin is the middle of the path, which sits above the middle of the view box. -->
    <svg
      class="absolute -top-27.5 -right-22.5 size-80 origin-[50%_43%] animate-shape-spin opacity-18 motion-reduce:animate-none max-sm:hidden"
      viewBox="0 0 100 100"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        d="M50 2c6 0 9 6 14 8s12-1 16 3 1 11 3 16 8 8 8 14-6 9-8 14 1 12-3 16-11 1-16 3-8 8-14 8-9-6-14-8-12 1-16-3-1-11-3-16-8-8-8-14 6-9 8-14-1-12 3-16 11-1 16-3 8-8 14-8z"
      />
    </svg>

    <div
      class="relative flex flex-col gap-1 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto_auto] max-sm:items-center max-sm:gap-x-2 max-sm:gap-y-0"
    >
      <h2
        id="balance-title"
        class="text-[15px] leading-5 font-medium opacity-90 max-sm:col-start-1 max-sm:row-start-1 max-sm:text-body-small max-sm:text-on-surface-variant"
      >
        {{ partial ? 'Partial balance' : 'Total balance' }}
      </h2>
      <div class="flex flex-wrap items-center gap-2.5 max-sm:contents">
        <!-- A failed read is not drawn as the loading placeholder: there is no amount to hide. -->
        <span
          v-if="failed"
          class="font-display text-headline-small font-bold max-sm:col-start-1 max-sm:row-start-2 max-sm:leading-10 sm:leading-14"
          data-testid="total-balance"
        >
          Unavailable
        </span>
        <OraMaskedAmount
          v-else
          class="font-display font-bold tracking-[-1px] whitespace-nowrap tabular-nums max-sm:col-start-1 max-sm:row-start-2 max-sm:text-[clamp(22px,7.2vw,28px)] max-sm:leading-10 sm:text-[48px] sm:leading-14"
          data-testid="total-balance"
          :value="total === null ? 'Rp –' : formatRupiah(total)"
          mask="Rp ••••••••"
          :masked="hidden"
        />
        <OraIconButton
          v-if="!failed"
          :label="hidden ? 'Show balance' : 'Hide balance'"
          :selected="hidden"
          :size="isPhone ? 'xs' : 's'"
          class="bg-on-primary-container text-on-primary! max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1 max-sm:bg-surface-container-high max-sm:text-on-surface!"
          @click="hidden = !hidden"
        >
          <IconEye stroke-width="1.8" :off="!hidden" />
        </OraIconButton>
      </div>
      <div v-if="$slots.actions" class="col-start-3 row-span-2 row-start-1">
        <slot name="actions" />
      </div>
      <p
        v-if="unsyncedText(unsynced)"
        class="mb-1.5 text-body-medium max-sm:col-span-full max-sm:row-start-4 max-sm:mt-1 max-sm:mb-0 max-sm:text-on-surface-variant"
      >
        {{ unsyncedText(unsynced) }}
      </p>
      <OraTag
        v-if="monthlyChange !== null"
        color="primary"
        size="m"
        class="self-start max-sm:col-span-full max-sm:row-start-3 max-sm:mt-3 max-sm:justify-self-start"
      >
        {{ formatSignedRupiah(monthlyChange) }} this month
      </OraTag>
    </div>

    <!-- On a phone a notice sits between the total and the wallets, as in the design. -->
    <slot name="banner" />

    <div
      class="relative mt-auto grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-2 max-sm:flex max-sm:flex-col max-sm:items-start max-sm:gap-3"
    >
      <!-- The tiles join the grid, or on a phone form a row that is swiped sideways. -->
      <div
        v-if="failed"
        class="col-span-full flex flex-wrap items-center gap-3 rounded-corner-xl bg-primary-container p-4 text-on-primary-container max-sm:self-stretch"
      >
        <p role="alert" class="flex-1 text-body-large">Couldn't load your wallets</p>
        <OraButton variant="tonal" size="s" @click="$emit('retry')">Retry</OraButton>
      </div>
      <div
        v-else
        class="contents max-sm:-mx-4 max-sm:flex max-sm:gap-2 max-sm:self-stretch max-sm:overflow-x-auto max-sm:px-4 max-sm:py-1 max-sm:[scrollbar-width:none]"
      >
        <RouterLink
          v-for="wallet in wallets"
          :key="wallet.id"
          :to="{ name: 'wallet', params: { id: wallet.id } }"
          class="state-layer focus-ring transition-morph flex min-h-30 min-w-0 flex-col justify-between gap-5 rounded-corner-xl bg-primary-container p-4 text-on-primary-container active:rounded-corner-lg max-sm:min-w-48 max-sm:flex-none sm:p-5"
        >
          <span class="flex min-w-0 items-center gap-2">
            <span class="truncate text-title-small font-semibold">{{ wallet.name }}</span>
            <FamilyIcon v-if="wallet.family" />
          </span>
          <OraMaskedAmount
            class="-mr-3 truncate font-display text-headline-small font-medium tabular-nums"
            :value="formatRupiah(wallet.balance)"
            mask="Rp ••••••"
            :masked="hidden"
          />
        </RouterLink>
        <button
          v-if="walletCount === 1"
          type="button"
          aria-haspopup="dialog"
          class="state-layer focus-ring transition-morph flex min-h-30 min-w-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-corner-xl border-2 border-dashed border-on-primary/70 p-4 text-on-primary active:rounded-corner-lg max-sm:min-w-48 max-sm:flex-none"
          @click="$emit('addWallet')"
        >
          <span
            class="flex size-10 items-center justify-center rounded-corner-md bg-primary-container text-on-primary-container"
          >
            <IconPlus class="size-5" />
          </span>
          <span class="text-label-large font-semibold">Add a wallet</span>
        </button>
      </div>
      <OraButton
        :as="RouterLink"
        :to="{ name: 'wallets' }"
        class="col-span-full mt-1 justify-self-start bg-on-primary-container! text-on-primary!"
      >
        {{
          walletCount === null
            ? 'All wallets'
            : walletCount === 1
              ? 'Manage wallets'
              : `All ${walletCount} wallets`
        }}
        <IconChevronRight />
      </OraButton>
    </div>
  </OraCard>
</template>
