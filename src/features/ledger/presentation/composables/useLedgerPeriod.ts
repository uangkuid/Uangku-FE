import { computed, watch } from 'vue'
import { useRoute, useRouter, type LocationQuery } from 'vue-router'
import { addDays, type IsoDate } from '@/core/common/date'
import { PERIODS, usePeriod } from '@/features/report/presentation/composables/usePeriod'
import type { Period } from '@/features/report/presentation/reportPeriod'

function kindIn({ period }: LocationQuery): Period {
  return PERIODS.find(({ value }) => value === period)?.value ?? 'monthly'
}

/** A day of the calendar, or null for today. */
function dayIn({ day }: LocationQuery): IsoDate | null {
  const real = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && addDays(day, 0) === day
  return real && day >= '1970-01-01' ? day : null
}

/**
 * The period of the ledger's screens, which the address keeps (`?period=`, `?day=`): from a statement
 * to an account and back, and from one statement to another, it stays the same.
 */
export function useLedgerPeriod(latest: () => IsoDate | undefined) {
  const route = useRoute()
  const router = useRouter()
  const period = usePeriod(latest)

  watch(
    () => [kindIn(route.query), dayIn(route.query)] as const,
    ([kind, day]) => {
      period.kind = kind
      period.anchor = day
    },
    { immediate: true },
  )

  /** Without the defaults, this month. */
  const query = computed(() => ({
    ...(period.kind !== 'monthly' && { period: period.kind }),
    ...(period.anchor && { day: period.anchor }),
  }))
  watch(query, (chosen) => {
    // Also runs after the address changed, when the two agree already.
    if (kindIn(route.query) === period.kind && dayIn(route.query) === period.anchor) return
    const { period: _kind, day: _day, ...others } = route.query
    void router.replace({ query: { ...others, ...chosen } })
  })

  return { period, query }
}
