<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import OraSleepingIcon from '@/core/designsystem/sleeping-icon/OraSleepingIcon.vue'
import { formatRupiah } from '@/core/common/rupiah'
import { formatShare, walletLook } from '@/features/wallet/presentation/components/walletLook'
import type { WalletAccount } from '@/features/wallet/presentation/walletAccount'

const props = defineProps<{
  wallet: WalletAccount
  /** Its place in the full list, which picks its colors. */
  index: number
  /** Percent of the total balance. */
  share: number
}>()

const look = computed(() => walletLook(props.wallet, props.index))
</script>

<!-- A wallet in the phone's list, which is an `OraList`. -->
<template>
  <OraListItem
    :as="RouterLink"
    :to="{ name: 'wallet', params: { id: wallet.id } }"
    class="gap-x-2.5! py-3!"
    :class="wallet.sleeping && 'text-on-surface-variant'"
  >
    <template #leading>
      <span
        aria-hidden="true"
        class="flex size-7 flex-none items-center justify-center rounded-corner-md text-[11px] font-bold"
        :class="look.glyph"
      >
        {{ wallet.glyph }}
      </span>
    </template>
    <template #headline>
      <span class="block truncate">{{ wallet.name }}</span>
    </template>
    <template #supporting>
      <span class="basis-full">
        {{
          wallet.unreadable ? "Can't be opened on this device" : `${formatShare(share)} of total`
        }}
      </span>
      <FamilyIcon v-if="wallet.family" labelled />
      <OraSleepingIcon v-if="wallet.sleeping" labelled />
    </template>
    <template v-if="!wallet.unreadable" #trailing>
      <span class="text-[16px] leading-6 font-bold whitespace-nowrap tabular-nums">
        {{ formatRupiah(wallet.balance) }}
      </span>
    </template>
  </OraListItem>
</template>
