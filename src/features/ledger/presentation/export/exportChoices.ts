import type { Component } from 'vue'
import IconBook from '@/core/designsystem/icons/IconBook.vue'
import IconDocument from '@/core/designsystem/icons/IconDocument.vue'
import IconScales from '@/core/designsystem/icons/IconScales.vue'
import IconTable from '@/core/designsystem/icons/IconTable.vue'
import IconTrendingLines from '@/core/designsystem/icons/IconTrendingLines.vue'
import type { Account } from '../../domain/model/Account'
import { accountName } from '../ledgerView'
import type { ExportTarget } from './reportFile'

/** Something of a report to make a file of. */
export interface ExportChoice {
  id: string
  label: string
  description: string
  icon: Component
  target: ExportTarget
}

export const REPORT_ICONS: Record<ExportTarget['report'], Component> = {
  'trial-balance': IconTable,
  'profit-and-loss': IconTrendingLines,
  'balance-sheet': IconScales,
  'general-ledger': IconBook,
  journal: IconBook,
}

/** What the general ledger offers: the account on show, if any, and the whole of it both ways. */
export function ledgerChoices(shown: Account | undefined): ExportChoice[] {
  const report = 'general-ledger'
  return [
    ...(shown
      ? [
          {
            id: 'account',
            label: accountName(shown),
            description: 'This account only',
            icon: IconBook,
            target: { report, accountId: shown.id } as const,
          },
        ]
      : []),
    {
      id: 'accounts',
      label: 'All accounts',
      description: 'Every account and its entries',
      icon: IconTable,
      target: { report },
    },
    {
      id: 'journal',
      label: 'Journal',
      description: 'Every entry by date',
      icon: IconDocument,
      target: { report: 'journal' },
    },
  ]
}
