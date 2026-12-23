import { computed } from 'vue'
import { defineStore } from 'pinia'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import type { Transaction } from '@/core/model'
import type { IsoDate } from '@/core/common/date'

/** A transaction as the detail sheet shows it. */
export interface TransactionDetail extends Omit<Transaction, 'date'> {
  id: string
  date: IsoDate
  subCategoryName?: string
}

/** The transaction whose detail side sheet is open over the current screen. App.vue renders it. */
export const useTransactionDetailStore = defineStore('transactionDetail', () => {
  const overlay = useOverlay<TransactionDetail>()
  const isOpen = computed(() => overlay.isOpen)
  const entry = computed(() => overlay.payload)

  return {
    isOpen,
    entry,
    open: (value: TransactionDetail) => overlay.open(value),
    close: () => overlay.close(),
  }
})
