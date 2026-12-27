<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import OraButtonGroup from '@/core/designsystem/button-group/OraButtonGroup.vue'
import OraEmptyState from '@/core/designsystem/empty-state/OraEmptyState.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import IconArrowLeft from '@/core/designsystem/icons/IconArrowLeft.vue'
import IconTransactions from '@/core/designsystem/icons/IconTransactions.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useElementWidth } from '@/core/designsystem/shared/useElementWidth'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import OraNavPanelButton from '@/core/layout/OraNavPanelButton.vue'
import OraPageHeader from '@/core/layout/OraPageHeader.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import FamilyKeySheet from '@/features/family/presentation/components/FamilyKeySheet.vue'
import OutOfDateNotice from '@/features/transaction/presentation/components/OutOfDateNotice.vue'
import TransactionDetails from '@/features/transaction/presentation/components/TransactionDetails.vue'
import { useTransactionDetails } from '@/features/transaction/presentation/composables/useTransactionDetails'
import { useTransactionsStore } from '@/features/transaction/presentation/stores/transactions'
import type { Book } from '../../domain/buildLedger'
import { walletAccountId } from '../../domain/model/Account'
import type { JournalEntry } from '../../domain/model/JournalEntry'
import AccountLedger from '../components/AccountLedger.vue'
import AccountList from '../components/AccountList.vue'
import ExportButton from '../components/export/ExportButton.vue'
import ExportSheet from '../components/export/ExportSheet.vue'
import LedgerJournal from '../components/LedgerJournal.vue'
import LedgerStatus from '../components/LedgerStatus.vue'
import LedgerToolbar from '../components/LedgerToolbar.vue'
import { useLedgerScreen } from '../composables/useLedgerScreen'
import { ledgerChoices } from '../export/exportChoices'
import { accountGroups, accountName, findAccount, noWallets, unpostedText } from '../ledgerView'

type View = 'accounts' | 'journal'

const props = withDefaults(
  defineProps<{
    /** The id of the account on show; without one, a wide screen picks the first. */
    account?: string
    book?: Book
    view?: View
  }>(),
  { account: undefined, book: 'personal', view: 'accounts' },
)

const views: { value: View; label: string }[] = [
  { value: 'accounts', label: 'Accounts' },
  { value: 'journal', label: 'Journal' },
]

/** The accounts' own room beside one of them, in px: `w-72` and the gap. */
const LIST = 304
/** From which width both fit, and from which an entry goes on one line. */
const TWO_PANES = 860
const TABLE = 600

const router = useRouter()
const transactions = useTransactionsStore()
const details = useTransactionDetails()
const isPhone = useIsPhone()
// They draw the category accounts.
void useCategoriesStore().load()

const content = useTemplateRef('content')
const width = useElementWidth(content)
const twoPanes = computed(() => !isPhone.value && width.value >= TWO_PANES)
const compact = computed(() => {
  const beside = twoPanes.value && props.view === 'accounts' ? LIST : 0
  return isPhone.value || width.value - beside < TABLE
})

const screen = useLedgerScreen(() => props.book)
const { accounting, period } = screen

const ledger = computed(() => screen.ledger)
const groups = computed(() => (ledger.value ? accountGroups(ledger.value, period.range) : []))
const chosen = computed(() => ledger.value && findAccount(ledger.value, props.account))
/** One that is not in this book, say because the book was switched, shows the list instead. */
const shown = computed(
  () => chosen.value ?? (twoPanes.value ? groups.value[0]?.rows[0]?.account : undefined),
)
/** With room for one pane, an account is a screen of its own. */
const alone = computed(() => props.view === 'accounts' && !twoPanes.value && !!chosen.value)

const exportable = computed(() => groups.value.length > 0)
const choices = computed(() =>
  ledgerChoices(
    props.view === 'accounts' && (twoPanes.value || alone.value) ? shown.value : undefined,
  ),
)

const title = computed(() =>
  alone.value && shown.value ? accountName(shown.value) : 'General ledger',
)
const check = computed(() =>
  [...accounting.checks.values()].find(
    ({ walletId }) => walletAccountId(walletId) === shown.value?.id,
  ),
)
/** A wallet says so with the difference it makes; the rest leaves the period's out. */
const missing = computed(() => {
  if (!ledger.value || (alone.value && shown.value?.type === 'asset')) return ''
  const { from, to } = period.range
  return unpostedText(ledger.value.unposted.filter(({ date }) => date >= from && date <= to))
})

function linkTo(to: { account?: string; book?: Book; view?: View }) {
  const query = { book: to.book ?? props.book, view: to.view ?? 'accounts' }
  return {
    name: 'ledger',
    params: { account: to.account ?? '' },
    // The defaults stay out of the address.
    query: {
      ...(query.book === 'family' && { book: query.book }),
      ...(query.view === 'journal' && { view: query.view }),
      ...screen.periodQuery,
    },
  }
}

async function chooseBook(next: Book) {
  await router.replace(linkTo({ book: next, view: props.view }))
  screen.unlock(next)
}

/** A transfer opens from the side of the wallet it is read in. */
function open({ transactionIds }: JournalEntry, accountId?: string) {
  const own = transactionIds.find((id) => {
    const walletId = transactions.get(id)?.walletId
    return walletId && walletAccountId(walletId) === accountId
  })
  const id = own ?? transactionIds[0]
  if (id) details.open(id)
}

// The control that opened it is gone from under the reader: the new screen's heading takes focus.
const heading = useTemplateRef('heading')
watch(alone, async () => {
  await nextTick()
  if (!twoPanes.value) heading.value?.focus({ preventScroll: true })
})
</script>

<template>
  <OraPageShell no-fab>
    <main class="min-w-0 flex-1 px-4 pt-8 pb-14 max-sm:pt-3 sm:px-8">
      <div ref="content" class="mx-auto flex max-w-310 flex-col gap-6 max-sm:gap-3">
        <div ref="heading" tabindex="-1" class="outline-none">
          <OraPageHeader :overline="isPhone ? period.title : 'Report'" :title="title">
            <template #leading>
              <OraIconButton
                v-if="alone"
                :as="RouterLink"
                v-bind="{ to: linkTo({}) }"
                label="Back to accounts"
                class="-ml-2 text-on-surface!"
              >
                <IconArrowLeft />
              </OraIconButton>
              <OraNavPanelButton v-else />
            </template>
            <ExportButton v-if="exportable && !isPhone" @click="screen.exporting.open()" />
          </OraPageHeader>
        </div>

        <LedgerToolbar
          :period="period"
          :book="screen.book"
          :has-family="screen.hasFamily"
          :period-only="alone"
          @book="chooseBook"
          @period="period.kind = $event"
        >
          <OraButtonGroup
            label="View"
            :fill="isPhone"
            :options="views"
            :selected="view"
            @select="router.replace(linkTo({ view: $event }))"
          />
        </LedgerToolbar>

        <OutOfDateNotice />
        <LedgerStatus
          v-if="!ledger"
          :failed="accounting.status === 'error'"
          :progress="accounting.progress"
          @retry="accounting.load()"
        />
        <template v-else>
          <p v-if="missing" class="text-body-medium text-on-surface-variant">{{ missing }}</p>
          <section
            v-if="!groups.length"
            aria-label="Accounts"
            class="rounded-card bg-surface-container-low p-2"
          >
            <OraEmptyState
              v-bind="noWallets(screen.book)"
              class="rounded-[24px] bg-surface-container-lowest"
            >
              <template #icon><IconTransactions /></template>
            </OraEmptyState>
          </section>
          <LedgerJournal
            v-else-if="view === 'journal'"
            :ledger="ledger"
            :range="period.range"
            :unit="period.unit"
            :compact="compact"
            @open="open($event)"
          />
          <div v-else class="flex flex-col gap-4" :class="twoPanes && 'flex-row! items-start'">
            <AccountList
              v-if="!alone"
              :class="twoPanes && 'w-72 flex-none'"
              :groups="groups"
              :selected="twoPanes ? shown?.id : undefined"
              :unit="period.unit"
              :link-to="(id) => linkTo({ account: id })"
            />
            <AccountLedger
              v-if="shown && (twoPanes || alone)"
              class="flex-1"
              :ledger="ledger"
              :account="shown"
              :range="period.range"
              :unit="period.unit"
              :check="check"
              :compact="compact"
              :titled="alone"
              @open="open"
            />
          </div>
          <ExportButton v-if="exportable && isPhone" size="m" @click="screen.exporting.open()" />
        </template>
      </div>
    </main>
  </OraPageShell>

  <TransactionDetails :details="details" />
  <OraOverlay>
    <FamilyKeySheet
      v-if="screen.familyKey.isOpen"
      :return-focus="heading"
      @close="screen.familyKey.close()"
    />
  </OraOverlay>
  <OraOverlay>
    <ExportSheet
      v-if="screen.exporting.isOpen && screen.exportSource"
      report="general-ledger"
      title="General ledger"
      :choices="choices"
      :initial="view === 'journal' ? 'journal' : undefined"
      :source="screen.exportSource"
      :return-focus="heading"
      @close="screen.exporting.close()"
    />
  </OraOverlay>
</template>
