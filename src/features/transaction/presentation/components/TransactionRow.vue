<script setup lang="ts">
import type { Component } from 'vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import type { CategoryKey } from '@/core/model'
import UnsyncedTag from './UnsyncedTag.vue'
import { formatRupiah, formatSignedRupiah } from '@/core/common/rupiah'

// Listeners and attributes such as `to` belong on the row's action.
defineOptions({ inheritAttrs: false })

const { as = 'button' } = defineProps<{
  category: CategoryKey
  categoryName: string
  /** The backend's picture of the category. */
  iconUrl?: string | null
  notes: string
  amount: number
  /** As it should read, e.g. `5 Jan 25`. */
  date: string
  wallet: string
  family?: boolean
  /** Hides the amount from onlookers. */
  masked?: boolean
  /** It only moved between two wallets: its amount is neither good nor bad news. */
  transfer?: boolean
  /** It did not open, so there is no amount to show. */
  unreadable?: boolean
  /** Only this device has it: see `UserTransaction`. */
  unsynced?: 'pending' | 'failed'
  /** Its details are on screen. */
  selected?: boolean
  as?: string | Component
}>()
</script>

<!-- A transaction in an `OraList`: category, amount and notes, then the date and wallet. -->
<template>
  <OraListItem
    :as="as"
    v-bind="$attrs"
    :aria-haspopup="as === 'button' ? 'dialog' : undefined"
    :class="
      selected && 'rounded-corner-xl! bg-secondary-container! inset-ring-2 inset-ring-primary'
    "
  >
    <template #leading>
      <CategoryIcon :category="category" :src="iconUrl" />
    </template>
    <template #headline>
      <span class="block text-body-large font-normal">{{ categoryName }}</span>
      <span
        v-if="!unreadable"
        class="block text-title-medium font-semibold whitespace-nowrap tabular-nums"
        :class="transfer ? 'text-on-surface' : amount < 0 ? 'text-error' : 'text-success'"
      >
        {{
          masked
            ? 'Rp ••••••'
            : transfer
              ? formatRupiah(Math.abs(amount))
              : formatSignedRupiah(amount)
        }}
      </span>
    </template>
    <template #supporting>
      {{ notes }}
      <UnsyncedTag v-if="unsynced" :state="unsynced" />
    </template>
    <template #trailing>
      <span class="flex flex-col items-end gap-2.5">
        <span class="text-label-small font-semibold text-on-surface-variant">{{ date }}</span>
        <span class="inline-flex items-center gap-1.5">
          <FamilyIcon v-if="family" />
          <span
            class="inline-flex h-6 items-center rounded-corner-sm bg-secondary px-2.5 text-label-small font-semibold text-on-secondary"
          >
            {{ wallet }}
          </span>
        </span>
      </span>
    </template>
  </OraListItem>
</template>
