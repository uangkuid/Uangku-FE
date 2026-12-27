import { computed, reactive } from 'vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import { useSessionStore } from '@/core/session/sessionStore'
import { sealedNameText } from '@/features/family/presentation/memberName'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import type { Book } from '../../domain/buildLedger'
import type { ExportSource } from '../export/reportFile'
import { useLedger } from './useLedger'
import { useLedgerPeriod } from './useLedgerPeriod'

/** What every screen of the ledger has: a book, the period it shows, and the ledger itself. */
export function useLedgerScreen(asked: () => Book) {
  const session = useSessionStore()
  const family = useFamilyStore()
  const familyKey = useOverlay()
  void family.load()

  const hasFamily = computed(() => !!session.user?.family)
  /** The family's opens only with its key. */
  const book = computed<Book>(() =>
    asked() === 'family' && hasFamily.value && !family.locked ? 'family' : 'personal',
  )
  const accounting = useLedger(() => book.value)
  const { period, query } = useLedgerPeriod(() => accounting.lastDate)
  const ledger = computed(() => (period.settled ? accounting.ledger : null))
  const exporting = useOverlay()

  return reactive({
    hasFamily,
    book,
    accounting,
    period,
    /** What an address needs to show the same period. */
    periodQuery: query,
    ledger,
    exporting,
    /** The figures on screen, for a file. */
    exportSource: computed<ExportSource | null>(
      () =>
        ledger.value && {
          ledger: ledger.value,
          range: period.range,
          unit: period.unit,
          familyName: family.details && sealedNameText(family.details.name, 'Family'),
          checks: [...accounting.checks.values()],
          unreadable: accounting.unreadable,
        },
    ),
    familyKey,
    /** After the address has the book: an open overlay holds a navigation back. */
    unlock(chosen: Book) {
      if (chosen === 'family' && family.locked) familyKey.open()
    },
  })
}
