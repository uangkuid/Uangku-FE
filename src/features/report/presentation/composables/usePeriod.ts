import { computed, reactive, ref } from 'vue'
import { toIso, type IsoDate } from '@/core/common/date'
import { useClock } from '@/core/common/useClock'
import { useIncomeDayStore } from '@/features/auth/presentation/stores/incomeDay'
import { contains, periodOf, periodTitle, shiftPeriod, type Period } from '../reportPeriod'

export const PERIODS: { value: Period; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
]
const UNITS: Record<Period, string> = { weekly: 'week', monthly: 'month', yearly: 'year' }

/**
 * The week, month or year a screen shows, today's at first. The user can go back to 1970, and
 * forward to today or to the day `latest` gives when that is later.
 */
export function usePeriod(latest: () => IsoDate | undefined = () => undefined) {
  // A month starts on the day the user is paid.
  const months = useIncomeDayStore()
  void months.load()

  const now = useClock()
  const today = computed(() => toIso(now.value))
  const kind = ref<Period>('monthly')
  /** A day in the period on show; null follows today. */
  const anchor = ref<IsoDate | null>(null)
  const range = computed(() => periodOf(kind.value, anchor.value ?? today.value, months.startDay))
  const last = computed(() => {
    const day = latest()
    return day && day > today.value ? day : today.value
  })

  function move(count: number) {
    const next = shiftPeriod(kind.value, range.value, count, months.startDay)
    anchor.value = contains(next, today.value) ? null : next.from
  }

  return reactive({
    kind,
    anchor,
    range,
    today,
    startDay: computed(() => months.startDay),
    unit: computed(() => UNITS[kind.value]),
    title: computed(() => periodTitle(kind.value, range.value, today.value, months.startDay)),
    current: computed(() => contains(range.value, today.value)),
    /** The backend takes no date before 1970. */
    isFirst: computed(
      () => shiftPeriod(kind.value, range.value, -1, months.startDay).from < '1970-01-01',
    ),
    isLast: computed(() => range.value.to >= last.value),
    /** Only a month depends on the income day: a week and a year show without it. */
    settled: computed(() => kind.value !== 'monthly' || months.ready),
    move,
  })
}
