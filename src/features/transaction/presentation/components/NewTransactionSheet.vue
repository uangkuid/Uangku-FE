<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  useId,
  useTemplateRef,
  watch,
} from 'vue'
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
import IconClose from '@/core/designsystem/icons/IconClose.vue'
import IconSwap from '@/core/designsystem/icons/IconSwap.vue'
import IconLock from '@/core/designsystem/icons/IconLock.vue'
import AmountField from '@/features/transaction/presentation/components/AmountField.vue'
import {
  GRID_SIZE,
  gridChoices,
  type CategoryChoice,
} from '@/features/transaction/presentation/components/categories'
import { categoryKeyFor } from '@/core/designsystem/category-icon/categoryIcons'
import CategoryGrid from '@/features/transaction/presentation/components/CategoryGrid.vue'
import CategorySheet from '@/features/transaction/presentation/components/CategorySheet.vue'
import DatePicker from '@/features/transaction/presentation/components/DatePicker.vue'
import WalletPicker from '@/features/transaction/presentation/components/WalletPicker.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraButtonGroup from '@/core/designsystem/button-group/OraButtonGroup.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraSheet from '@/core/designsystem/sheet/OraSheet.vue'
import OraSnackbar from '@/core/designsystem/snackbar/OraSnackbar.vue'
import OraSplitButton from '@/core/designsystem/split-button/OraSplitButton.vue'
import OraTextArea from '@/core/designsystem/text-area/OraTextArea.vue'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import type { CategoryType } from '@/core/model'
import {
  recordedTransfer,
  type TransactionKind,
  type UserTransaction,
} from '@/features/transaction/domain/model/UserTransaction'
import { TransactionError } from '@/features/transaction/domain/TransactionError'
import { useTransactionsStore } from '@/features/transaction/presentation/stores/transactions'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { useOutboxStore } from '@/features/transaction/presentation/stores/outbox'
import { transactionErrorCopy } from '@/features/transaction/presentation/transactionErrorCopy'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import {
  addDays,
  formatDayMonth,
  formatWeekday,
  today as deviceToday,
  type IsoDate,
} from '@/core/common/date'
import { formatRupiah } from '@/core/common/rupiah'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import { useSessionStore } from '@/core/session/sessionStore'

type DateChoice = 'yesterday' | 'today' | 'pick'

/** Something the form recorded, which can still be taken back. */
interface Saved {
  text: string
  undo: () => Promise<void>
}

const props = defineProps<{
  /** The transaction to change; without it the form makes a new one. */
  editId?: string
  /** The wallet a new one starts with, when it can take a transaction. */
  walletId?: string
}>()

const quickAmounts = [
  { label: '+10rb', value: 10_000 },
  { label: '+50rb', value: 50_000 },
  { label: '+100rb', value: 100_000 },
  { label: '+500rb', value: 500_000 },
]
const today = deviceToday()

const transactions = useTransactionsStore()
/** As it was when the form opened: a change made elsewhere since then is not written over. */
const original = props.editId ? transactions.get(props.editId) : undefined
/** Both of its sides, when that is a transfer. */
const originalTransfer = props.editId ? transactions.getTransfer(props.editId) : null

/** Only this device has it, so it can still go into another wallet. */
const queued = !!original?.unsynced
/** What is recorded now stays on this device until the backend can be reached. */
const copies = useSavedCopiesStore()
const outbox = useOutboxStore()
const keeping = computed(() => !copies.reachable && outbox.canKeep())

const categoryStore = useCategoriesStore()
void categoryStore.load()

const walletStore = useWalletsStore()
void walletStore.load()
/** Awake, and open on this device. */
const usable = computed(() => walletStore.list.filter((item) => !item.sleeping && !item.unreadable))
/** The queue holds none for a family's wallet: whether its key is current takes the backend. */
const personalOnly = computed(() => queued || keeping.value)
/** The wallets that can take a transaction. */
const wallets = computed(() =>
  personalOnly.value ? usable.value.filter((item) => !item.family) : usable.value,
)
const familyHidden = computed(() => wallets.value.length < usable.value.length)
/** One that was chosen and cannot be used any more is asked for again, never swapped for another. */
const isOut = (id?: string) =>
  !!id &&
  !wallets.value.some((item) => item.id === id) &&
  (queued || usable.value.some((item) => item.id === id))
const personalPending = computed(() => ['idle', 'loading'].includes(walletStore.status))
/** Of the personal and the family's wallets together: either may fail without hiding the other's. */
const walletsStatus = computed(() => {
  const { status: personal, familyStatus: shared } = walletStore
  if (personalPending.value) return 'loading'
  if (personal === 'error' || shared === 'error') return 'error'
  return shared === 'loading' && !wallets.value.length ? 'loading' : 'ready'
})

const types: { value: TransactionKind; label: string; glyph: string }[] = [
  { value: 'expense', label: 'Expense', glyph: '−' },
  { value: 'income', label: 'Income', glyph: '+' },
  { value: 'transfer', label: 'Transfer', glyph: '⇄' },
]
const saveOptions = [{ value: 'another', label: 'Save & add another' }]

/** The form asks to be closed; its draft goes with it. */
const emit = defineEmits<{ close: [] }>()

const titleId = useId()
const notesId = useId()

const type = ref<TransactionKind>(original?.transfer ? 'transfer' : (original?.type ?? 'expense'))
const isTransfer = computed(() => type.value === 'transfer')
const amount = ref(original?.amount ?? 0)
/** The picked category or subcategory. */
const category = ref(original && !original.transfer ? choiceOf(original) : undefined)
// A subcategory is its user's own: the pick does not outlive the user who made it.
const session = useSessionStore()
watch(
  () => session.user?.id,
  () => (category.value = undefined),
)
// The wallet the form was opened from, or else the oldest (the "Cash" of sign-up). The personal and the
// family's wallets arrive apart, in any order, and one may be put to sleep: until the user picks one,
// the form follows the list. A family's wallet is no default while the personal ones are on their way.
const queuedFrom = originalTransfer?.out.walletId ?? original?.walletId
const pickedWallet = ref<string | undefined>(queued ? queuedFrom : undefined)
const wallet = computed({
  get: () => {
    if (isOut(pickedWallet.value ?? props.walletId)) return ''
    const known = (id?: string) => wallets.value.find((item) => item.id === id)
    const first = wallets.value.find((item) => !item.family || !personalPending.value)
    return (known(pickedWallet.value) ?? known(props.walletId) ?? first)?.id ?? ''
  },
  set: (id) => (pickedWallet.value = id),
})
/** Where a transfer goes, from `wallet`: until the user picks one, the first other wallet. */
const pickedTo = ref<string | undefined>(queued ? originalTransfer?.in.walletId : undefined)
const toWallet = computed({
  get: () => {
    if (isOut(pickedTo.value)) return ''
    const picked = wallets.value.find((item) => item.id === pickedTo.value)
    const others = wallets.value.filter((item) => item.id !== wallet.value)
    return (picked ?? others.find((item) => !item.family || !personalPending.value))?.id ?? ''
  },
  set: (id) => (pickedTo.value = id),
})
function swapWallets() {
  const [from, to] = [wallet.value, toWallet.value]
  wallet.value = to
  toWallet.value = from
}
const routeError = computed(() => {
  // With none at all, the pickers say so.
  if (!isTransfer.value || !wallets.value.length) return ''
  if (wallets.value.length === 1) {
    return walletsStatus.value === 'ready' ? 'You need two wallets that are awake to transfer' : ''
  }
  if (!wallet.value || !toWallet.value) return tried.value ? 'Pick both wallets' : ''
  return wallet.value === toWallet.value ? 'Pick two different wallets' : ''
})
const walletError = computed(() =>
  tried.value && !isTransfer.value && wallets.value.length && !wallet.value ? 'Pick a wallet' : '',
)
const notes = ref(original?.notes ?? '')

const dateChoice = ref<DateChoice>(original && original.date !== today ? 'pick' : 'today')
/** The day confirmed in the date picker, kept while another choice is selected. */
const pickedDate = ref<IsoDate | undefined>(
  original && original.date !== today ? original.date : undefined,
)
const date = computed(() => {
  if (dateChoice.value === 'yesterday') return addDays(today, -1)
  return dateChoice.value === 'pick' && pickedDate.value ? pickedDate.value : today
})
const dateOptions = computed<{ value: DateChoice; label: string }[]>(() => [
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'today', label: `Today, ${formatDayMonth(today)}` },
  { value: 'pick', label: pickedDate.value ? formatWeekday(pickedDate.value) : 'Pick date…' },
])
const pickerOpen = ref(false)
const categoriesOpen = ref(false)

/** What a change leaves as it is. */
const originalText = computed(() => {
  if (!original) return ''
  if (queued) {
    const rest = originalTransfer ? 'its wallets' : 'its wallet'
    return `This ${typeName.value.toLowerCase()} isn't synced yet, so you can change ${rest} too. The type can't be changed.`
  }
  const nameOf = (id?: string) => (id && walletStore.find(id)?.name) || 'its wallet'
  if (originalTransfer) {
    const { out, in: into } = originalTransfer
    return `Transfer from ${nameOf(out.walletId)} to ${nameOf(into.walletId)}. The type and wallets can't be changed.`
  }
  return `${typeName.value} in ${nameOf(original.walletId)}. The type and wallet can't be changed.`
})

const typeName = computed(() => types.find((option) => option.value === type.value)!.label)
/** A transfer has no category. */
const categoryType = computed<CategoryType>(() => (type.value === 'income' ? 'income' : 'expense'))
const categoryList = computed(() => categoryStore.ofType(categoryType.value))
const choices = computed(() =>
  gridChoices(categoryList.value, GRID_SIZE[categoryType.value], category.value),
)

// Errors show from the first attempt to save.
const tried = ref(false)
const amountError = computed(() =>
  tried.value && !amount.value ? 'Enter an amount above Rp 0' : undefined,
)
const categoryError = computed(() =>
  tried.value && !category.value ? 'Choose a category' : undefined,
)

const saving = ref(false)
// Back closes the form from outside; a failure would then go unseen.
const formStore = useTransactionFormStore()
watch(saving, (now) => (formStore.saving = now), { flush: 'sync' })
onUnmounted(() => (formStore.saving = false))
/** Why the last try to save failed. */
const failure = ref('')
/** What was just saved with "Save & add another", until the form is used again. */
const saved = shallowRef<Saved>()
watch([type, amount, category, wallet, toWallet, date, notes], () => {
  saved.value = undefined
  failure.value = ''
})

function pickType(value: TransactionKind) {
  if (value === type.value) return
  type.value = value
  category.value = undefined
}

const dateSection = useTemplateRef('dateSection')

/** Returns focus to the date buttons when the picker leaves. */
async function focusDate() {
  await nextTick()
  const pressed = dateSection.value?.querySelector<HTMLElement>('[aria-pressed="true"]')
  pressed?.focus({ preventScroll: true })
}

function pickDateChoice(choice: DateChoice) {
  if (choice === 'pick') {
    pickerOpen.value = !pickerOpen.value
  } else {
    dateChoice.value = choice
    pickerOpen.value = false
  }
}

function closePicker(confirmed?: IsoDate) {
  if (confirmed) {
    pickedDate.value = confirmed
    dateChoice.value = 'pick'
  }
  pickerOpen.value = false
  focusDate()
}

function pickShortcut(key?: string) {
  category.value = choices.value.find((choice) => choice.key === key)
}

function pickCategory(choice: CategoryChoice) {
  category.value = choice
  categoriesOpen.value = false
}

/** A stored transaction's category, as the form selects it. */
function choiceOf({ categoryId, categoryName, subCategory }: UserTransaction): CategoryChoice {
  return {
    key: subCategory ? `${categoryId}/${subCategory.id}` : categoryId,
    categoryId,
    subCategoryId: subCategory?.id,
    name: subCategory?.name ?? categoryName,
    icon: categoryKeyFor(categoryName),
    iconUrl: null,
  }
}

const newIds = () => ({
  /** Of the transaction, and of a transfer's side in the wallet it leaves. */
  own: crypto.randomUUID(),
  /** Of a transfer's side in the wallet it reaches. */
  other: crypto.randomUUID(),
  transfer: crypto.randomUUID(),
})
/** The draft's ids: kept until it is saved, so that trying again never records it twice. */
let draftIds = newIds()
/** Everything that tries to save this draft have sent. */
const tries = new Set<string>()

/** What the form says, or null while something is missing. */
function filledIn() {
  const choice = category.value
  if (!amount.value || !choice) return null
  const listed = categoryStore.list.find((item) => item.id === choice.categoryId)
  return {
    typeId: listed?.typeId,
    changes: {
      categoryId: choice.categoryId,
      categoryName: listed?.name ?? original?.categoryName ?? choice.name,
      subCategory: choice.subCategoryId ? { id: choice.subCategoryId, name: choice.name } : null,
      amount: amount.value,
      notes: notes.value,
      date: date.value,
    },
  }
}

/** Sends a draft. `stored` is what the backend then has, for when it does but only a retry tells. */
async function sendDraft<Result>(
  draft: object,
  request: () => Promise<Result>,
  stored: () => Result,
): Promise<Result> {
  const sent = JSON.stringify(draft)
  try {
    return await request()
  } catch (error) {
    const alreadySaved = error instanceof TransactionError && error.reason === 'alreadySaved'
    if (!alreadySaved) tries.add(sent)
    // Only an answer was lost, and nothing else was ever sent: this very draft is stored.
    if (!alreadySaved || tries.size !== 1 || !tries.has(sent)) throw error
    return stored()
  }
}

const isFamilyWallet = (id: string) => walletStore.find(id)?.family ?? false
/** Never says that the backend has what is still on its way there. */
const savedText = (label: string, saved: number, unsynced: UserTransaction['unsynced']) => {
  const what = `${label} ${formatRupiah(saved)} saved`
  if (!unsynced) return `${what} · encrypted on this device`
  return `${what} on this device${unsynced === 'sending' ? '' : ' · not synced yet'}`
}

/** Sends the form's transaction; undefined while something is missing. */
async function recordTransaction(): Promise<Saved | undefined> {
  const form = filledIn()
  if (!form?.typeId || !wallet.value) return
  const label = typeName.value
  const fields = {
    id: draftIds.own,
    walletId: wallet.value,
    type: categoryType.value,
    ...form.changes,
  }
  const draft = { ...fields, typeId: form.typeId }
  const transaction = await sendDraft<UserTransaction>(
    draft,
    () => transactions.record(draft),
    () => ({
      ...fields,
      transfer: null,
      revision: 1,
      family: isFamilyWallet(fields.walletId),
      recordedBy: session.user?.id ?? '',
      recordedAt: new Date().toISOString(),
      unverified: false,
    }),
  )
  return {
    text: savedText(label, fields.amount, transaction.unsynced),
    undo: () => transactions.remove(transaction),
  }
}

async function recordTransfer(): Promise<Saved | undefined> {
  if (!wallet.value || !toWallet.value || routeError.value) return
  const draft = {
    id: draftIds.transfer,
    out: { transactionId: draftIds.own, walletId: wallet.value },
    in: { transactionId: draftIds.other, walletId: toWallet.value },
    amount: amount.value,
    notes: notes.value,
    date: date.value,
  }
  const family = { out: isFamilyWallet(draft.out.walletId), in: isFamilyWallet(draft.in.walletId) }
  const transfer = await sendDraft(
    draft,
    () => transactions.recordTransfer(draft),
    () => recordedTransfer(draft, family, session.user?.id ?? ''),
  )
  return {
    text: savedText('Transfer', draft.amount, transfer.out.unsynced),
    undo: () => transactions.removeTransfer(transfer),
  }
}

async function record(another: boolean) {
  const recorded = await (isTransfer.value ? recordTransfer() : recordTransaction())
  if (!recorded) return
  if (!another) return emit('close')
  draftIds = newIds()
  tries.clear()
  amount.value = 0
  category.value = undefined
  notes.value = ''
  tried.value = false
  // After the form's own changes, which take the confirmation away.
  await nextTick()
  saved.value = recorded
}

/** Saves the changes to `original`. */
async function change() {
  if (queued) {
    const form = isTransfer.value ? undefined : filledIn()!
    await transactions.editQueued(original!.id, {
      amount: amount.value,
      notes: notes.value,
      date: date.value,
      ...form?.changes,
      ...(form?.typeId && { typeId: form.typeId }),
      walletId: wallet.value,
      ...(isTransfer.value && { toWalletId: toWallet.value }),
    })
  } else if (original?.transfer) {
    // The other side went out of reach since the details offered to change it.
    if (!originalTransfer) throw new TransactionError('changed')
    const changes = { amount: amount.value, notes: notes.value, date: date.value }
    await transactions.updateTransfer(originalTransfer, changes)
  } else {
    await transactions.update(original!, filledIn()!.changes)
  }
  emit('close')
}

/** Runs one request at a time and shows why it failed. */
async function send(whatFailed: string, request: () => Promise<unknown>) {
  if (saving.value) return
  const focused = document.activeElement
  saving.value = true
  failure.value = ''
  try {
    await request()
  } catch (error) {
    failure.value = transactionErrorCopy(error, whatFailed, isTransfer.value)
  } finally {
    saving.value = false
  }
  // The fields and buttons lost the focus while they were off.
  await nextTick()
  if (saved.value) amountField.value?.focus()
  else if (failure.value && focused instanceof HTMLElement) focused.focus()
}

function save(another = false) {
  tried.value = true
  if (isTransfer.value ? !amount.value : !filledIn()) return
  if (queued && (!wallet.value || (isTransfer.value && (!toWallet.value || routeError.value))))
    return
  if (original) return send('save the changes', change)
  const what = isTransfer.value ? 'save the transfer' : 'save the transaction'
  return send(what, () => record(another))
}

function undo() {
  const recorded = saved.value
  if (!recorded) return
  return send('undo it', async () => {
    await recorded.undo()
    saved.value = undefined
  })
}

/** Closes the form and its draft; not while it is being saved, or a failure would go unseen. */
function close() {
  if (!saving.value) emit('close')
}

/** Closes the sheet on top: the category list first, then the form and its draft. */
function dismiss() {
  if (categoriesOpen.value) categoriesOpen.value = false
  else close()
}

// Escape backs out one layer at a time. Menus stop the event before it gets here.
function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (!categoriesOpen.value && pickerOpen.value) closePicker()
  else dismiss()
}

const root = useTemplateRef('root')

// As on Android, a tap outside an open menu only closes that menu. The press is checked before the
// menu has reacted to it.
let pressClosesMenu = false

function onScrimPointerdown() {
  pressClosesMenu = !!root.value?.querySelector('[role="menu"], [role="listbox"]')
}

function onScrimClick() {
  if (!pressClosesMenu) dismiss()
}

const amountField = useTemplateRef('amountField')

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  amountField.value?.focus()
})
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<!-- A sheet over the page it was opened from; App.vue makes that page inert. -->
<template>
  <div ref="root" class="fixed inset-0 z-40 overflow-clip">
    <!-- Keyboard users dismiss with Escape or the Close button. -->
    <div
      aria-hidden="true"
      data-testid="scrim"
      class="absolute inset-0 bg-scrim [transition:opacity_var(--motion-slow-effects)] starting:opacity-0 sheet-leaving:opacity-0"
      :class="categoriesOpen ? 'opacity-40' : 'opacity-32'"
      @pointerdown="onScrimPointerdown"
      @click="onScrimClick"
    ></div>

    <OraSheet
      :title-id="titleId"
      :title="original ? 'Edit transaction' : 'New transaction'"
      overline="Transactions"
      :covered="categoriesOpen"
      class="w-[min(580px,calc(100%-32px))] [transition:translate_var(--motion-default-spatial),scale_var(--motion-default-spatial),transform_var(--motion-default-spatial)] max-sm:origin-top max-sm:starting:translate-y-full max-sm:sheet-leaving:translate-y-full sm:origin-right sm:starting:translate-x-[calc(100%+32px)] sm:sheet-leaving:translate-x-[calc(100%+32px)]"
      :class="categoriesOpen && 'max-sm:scale-95 sm:-translate-x-10 sm:scale-94'"
      @uncover="categoriesOpen = false"
      @dismiss="close"
    >
      <template #action>
        <OraIconButton
          label="Close"
          class="bg-surface-container-high text-on-surface!"
          :disabled="saving"
          @click="close"
        >
          <IconClose />
        </OraIconButton>
      </template>

      <!-- What is typed while it is being saved would be lost, so nothing can be. -->
      <form
        class="flex flex-col gap-5.5 px-6 pt-2 pb-6"
        novalidate
        :inert="saving || undefined"
        @submit.prevent="save()"
      >
        <p
          v-if="original"
          class="rounded-corner-lg bg-surface-container-high px-4 py-3 text-body-medium text-on-surface-variant"
        >
          {{ originalText }}
        </p>
        <OraButtonGroup
          v-else
          label="Transaction type"
          size="m"
          fill
          :options="types"
          :selected="type"
          @select="pickType"
        >
          <template #icon="{ option }">
            <span aria-hidden="true" class="text-[18px] leading-none">
              {{ types.find((item) => item.value === option.value)?.glyph }}
            </span>
          </template>
        </OraButtonGroup>

        <AmountField
          ref="amountField"
          v-model="amount"
          :type="type"
          :quick-amounts="quickAmounts"
          :error="amountError"
        />

        <CategoryGrid
          v-if="!isTransfer"
          :model-value="category?.key"
          :choices="choices"
          :status="categoryStore.status"
          :more-open="categoriesOpen"
          :error="categoryError"
          @update:model-value="pickShortcut"
          @more="categoriesOpen = true"
          @retry="categoryStore.load()"
        />
        <WalletPicker
          v-if="(!original || queued) && !isTransfer"
          v-model="wallet"
          label="Wallet"
          :wallets="wallets"
          :status="walletsStatus"
          @retry="walletStore.load()"
        />
        <div v-else-if="!original || queued" class="flex flex-col gap-4">
          <WalletPicker
            v-model="wallet"
            label="From wallet"
            :wallets="wallets"
            :status="walletsStatus"
            @retry="walletStore.load()"
          />
          <OraButton
            v-if="wallet && toWallet && !routeError"
            variant="text"
            size="s"
            class="-my-2 self-start"
            @click="swapWallets"
          >
            <IconSwap />
            Swap wallets
          </OraButton>
          <WalletPicker
            v-model="toWallet"
            label="To wallet"
            :wallets="wallets"
            :status="walletsStatus"
            @retry="walletStore.load()"
          />
          <span
            v-if="routeError"
            role="alert"
            class="-mt-1.5 px-3 text-[13px] leading-4.5 font-semibold text-error"
          >
            {{ routeError }}
          </span>
        </div>

        <p
          v-if="walletError"
          role="alert"
          class="-mt-3 px-3 text-[13px] leading-4.5 font-semibold text-error"
        >
          {{ walletError }}
        </p>
        <p
          v-if="familyHidden && (!original || queued)"
          class="-mt-3 px-3 text-body-small text-on-surface-variant"
        >
          {{
            keeping
              ? 'Family wallets need a connection.'
              : 'Until it’s synced, it can only go into a personal wallet.'
          }}
        </p>

        <div ref="dateSection" class="flex flex-col gap-2.5">
          <span class="text-title-small font-semibold">Date</span>
          <OraButtonGroup
            label="Date"
            selection="toggle"
            :options="dateOptions"
            :selected="dateChoice"
            @select="pickDateChoice"
          />
          <DatePicker
            v-if="pickerOpen"
            class="mt-1"
            :initial="pickedDate ?? date"
            :today="today"
            :years="transactions.years"
            :activity-on="transactions.activityOn"
            @view="transactions.load([$event])"
            @confirm="closePicker"
            @cancel="closePicker()"
          />
        </div>

        <OraTextArea
          :id="notesId"
          v-model="notes"
          label="Notes (optional)"
          placeholder="e.g. Lunch with team"
        />

        <span class="flex items-center gap-2 text-body-small text-on-surface-variant">
          <IconLock class="size-3.5 flex-none" stroke-width="2.2" />
          {{
            keeping
              ? 'Encrypted and saved on this device. It syncs when you’re back online.'
              : 'Encrypted on this device before it syncs.'
          }}
        </span>
      </form>

      <template #footer>
        <!--
          Save and Cancel slide away under the sheet's edge while the calendar is open, so a tap meant
          for a day or its Confirm cannot save.
        -->
        <footer
          class="relative grid bg-surface-container px-6 [transition:grid-template-rows_var(--motion-default-spatial)]"
          :class="pickerOpen ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]'"
        >
          <OraSnackbar
            v-if="saved"
            v-show="!pickerOpen"
            action="Undo"
            class="absolute inset-x-6 bottom-full"
            @action="undo"
          >
            <template #icon><IconCheck /></template>
            {{ saved.text }}
          </OraSnackbar>
          <p
            v-if="failure"
            v-show="!pickerOpen"
            role="alert"
            class="absolute inset-x-6 bottom-full rounded-corner-lg bg-error-container px-4 py-3 text-body-medium font-semibold text-on-error-container"
          >
            {{ failure }}
          </p>
          <!-- Not clipped here: the save menu opens above the footer. -->
          <div class="min-h-0" data-testid="form-actions" :inert="pickerOpen || undefined">
            <div class="flex items-center justify-between gap-3 pt-4 pb-6">
              <OraButton
                variant="text"
                size="m"
                class="text-error!"
                :disabled="saving"
                @click="close"
              >
                Cancel
              </OraButton>
              <OraButton v-if="original" size="m" :disabled="saving" @click="save()">
                <IconCheck />
                {{ saving ? 'Saving…' : 'Save changes' }}
              </OraButton>
              <OraSplitButton
                v-else
                :label="saving ? 'Saving…' : 'Save'"
                menu-label="More save options"
                :items="saveOptions"
                :disabled="saving"
                @click="save()"
                @select="save(true)"
              >
                <template #icon><IconCheck /></template>
              </OraSplitButton>
            </div>
          </div>
        </footer>
      </template>
    </OraSheet>

    <CategorySheet
      v-if="!isTransfer"
      :open="categoriesOpen"
      :type-name="typeName"
      :categories="categoryList"
      :selected="category?.key"
      @select="pickCategory"
      @close="categoriesOpen = false"
    />
  </div>
</template>
