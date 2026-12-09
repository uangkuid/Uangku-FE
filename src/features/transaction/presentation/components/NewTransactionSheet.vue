<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useId, useTemplateRef, watch } from 'vue'
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
import IconClose from '@/core/designsystem/icons/IconClose.vue'
import IconLock from '@/core/designsystem/icons/IconLock.vue'
import AmountField from '@/features/transaction/presentation/components/AmountField.vue'
import {
  GRID_SIZE,
  gridChoices,
  type CategoryChoice,
} from '@/features/transaction/presentation/components/categories'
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
import { homeData } from '@/features/home/data/prototype/home'
import {
  newTransactionData,
  type TransactionType,
} from '@/features/transaction/data/prototype/newTransaction'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { addDays, formatDayMonth, formatWeekday, type IsoDate } from '@/core/common/date'
import { formatRupiah } from '@/core/common/rupiah'
import { useSessionStore } from '@/core/session/sessionStore'

type DateChoice = 'yesterday' | 'today' | 'pick'

const { today, quickAmounts } = newTransactionData

const categoryStore = useCategoriesStore()
void categoryStore.load()

const walletStore = useWalletsStore()
void walletStore.load()
/** The wallets that can take a transaction: awake, and open on this device. */
const wallets = computed(() =>
  walletStore.list
    .filter((item) => !item.sleeping && !item.unreadable)
    .map(({ name, family }) => ({ name, family })),
)

/** `name` if that wallet can be used, or else the one at `fallback` (the first if there is none). */
function usable(name: string, fallback = 0) {
  if (wallets.value.some((item) => item.name === name)) return name
  return (wallets.value[fallback] ?? wallets.value[0])?.name ?? ''
}

const types: { value: TransactionType; label: string; glyph: string }[] = [
  { value: 'expense', label: 'Expense', glyph: '−' },
  { value: 'income', label: 'Income', glyph: '+' },
  { value: 'transfer', label: 'Transfer', glyph: '⇄' },
]
const saveOptions = [
  { value: 'another', label: 'Save & add another' },
  { value: 'recurring', label: 'Save as recurring' },
]

/** The form asks to be closed; its draft goes with it. */
const emit = defineEmits<{ close: [] }>()

const titleId = useId()
const notesId = useId()

const type = ref<TransactionType>('expense')
const amount = ref(0)
/** The picked category or subcategory. */
const category = ref<CategoryChoice>()
// A subcategory is its user's own: the pick does not outlive the user who made it.
const session = useSessionStore()
watch(
  () => session.user?.id,
  () => (category.value = undefined),
)
// The oldest wallet (the "Cash" of sign-up) by default, and from it to the next one for a transfer.
// The wallets may still be on their way, or one may be put to sleep: the picks follow the list.
const wallet = ref('')
const from = ref('')
const to = ref('')
watch(
  wallets,
  () => {
    wallet.value = usable(wallet.value)
    from.value = usable(from.value)
    to.value = usable(to.value, 1)
  },
  { immediate: true },
)
const notes = ref('')

const dateChoice = ref<DateChoice>('today')
/** The day confirmed in the date picker, kept while another choice is selected. */
const pickedDate = ref<IsoDate>()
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

const typeName = computed(() => types.find((option) => option.value === type.value)!.label)
const categoryList = computed(() =>
  type.value === 'transfer' ? [] : categoryStore.ofType(type.value),
)
const choices = computed(() =>
  type.value === 'transfer'
    ? []
    : gridChoices(categoryList.value, GRID_SIZE[type.value], category.value),
)

// Errors show from the first attempt to save.
const tried = ref(false)
const amountError = computed(() =>
  tried.value && !amount.value ? 'Enter an amount above Rp 0' : undefined,
)
const categoryError = computed(() =>
  tried.value && !category.value ? 'Choose a category' : undefined,
)
const sameWallet = computed(() => type.value === 'transfer' && from.value === to.value)

/** Text of the confirmation; empty while there is none. */
const savedMessage = ref('')

// The confirmation is about what was saved, so any change to the form dismisses it.
watch([type, amount, category, wallet, from, to, date, notes], () => (savedMessage.value = ''))

function pickType(value: TransactionType) {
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

/** Nothing is stored yet: a valid form only shows the confirmation. */
function save() {
  tried.value = true
  const complete =
    type.value === 'transfer'
      ? !!from.value && !sameWallet.value
      : !!category.value && !!wallet.value
  savedMessage.value =
    amount.value && complete
      ? `${typeName.value} ${formatRupiah(amount.value)} saved · encrypted on this device`
      : ''
}

/** Closes the sheet on top: the category list first, then the form and its draft. */
function dismiss() {
  if (categoriesOpen.value) categoriesOpen.value = false
  else emit('close')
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
      title="New transaction"
      overline="Transactions"
      :covered="categoriesOpen"
      class="w-[min(580px,calc(100%-32px))] [transition:translate_var(--motion-default-spatial),scale_var(--motion-default-spatial),transform_var(--motion-default-spatial)] max-sm:origin-top max-sm:starting:translate-y-full max-sm:sheet-leaving:translate-y-full sm:origin-right sm:starting:translate-x-[calc(100%+32px)] sm:sheet-leaving:translate-x-[calc(100%+32px)]"
      :class="categoriesOpen && 'max-sm:scale-95 sm:-translate-x-10 sm:scale-94'"
      @uncover="categoriesOpen = false"
      @dismiss="emit('close')"
    >
      <template #action>
        <OraIconButton
          label="Close"
          class="bg-surface-container-high text-on-surface!"
          @click="emit('close')"
        >
          <IconClose />
        </OraIconButton>
      </template>

      <form class="flex flex-col gap-5.5 px-6 pt-2 pb-6" novalidate @submit.prevent="save">
        <OraButtonGroup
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

        <div v-if="type === 'transfer'" class="flex flex-col gap-4">
          <WalletPicker
            v-model="from"
            label="From wallet"
            :wallets="wallets"
            :status="walletStore.status"
            @retry="walletStore.load()"
          />
          <WalletPicker
            v-model="to"
            label="To wallet"
            :wallets="wallets"
            :status="walletStore.status"
            @retry="walletStore.load()"
          />
          <span
            v-if="sameWallet"
            role="alert"
            class="-mt-1.5 px-3 text-[13px] leading-4.5 font-semibold text-error"
          >
            Pick two different wallets
          </span>
        </div>
        <template v-else>
          <CategoryGrid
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
            v-model="wallet"
            label="Wallet"
            :wallets="wallets"
            :family-name="homeData.familyName"
            :status="walletStore.status"
            @retry="walletStore.load()"
          />
        </template>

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
            :years="newTransactionData.years"
            :activity-on="newTransactionData.activityOn"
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
          Encrypted on this device before it syncs.
        </span>
      </form>

      <template #footer>
        <footer
          class="relative flex items-center justify-between gap-3 bg-surface-container px-6 pt-4 pb-6"
        >
          <OraSnackbar
            v-if="savedMessage"
            action="Undo"
            class="absolute inset-x-6 bottom-full"
            @action="savedMessage = ''"
          >
            <template #icon><IconCheck /></template>
            {{ savedMessage }}
          </OraSnackbar>
          <OraButton variant="text" size="m" class="text-error!" @click="emit('close')">
            Cancel
          </OraButton>
          <OraSplitButton
            label="Save"
            menu-label="More save options"
            :items="saveOptions"
            @click="save"
            @select="save"
          >
            <template #icon><IconCheck /></template>
          </OraSplitButton>
        </footer>
      </template>
    </OraSheet>

    <CategorySheet
      :open="categoriesOpen"
      :type-name="typeName"
      :categories="categoryList"
      :selected="category?.key"
      @select="pickCategory"
      @close="categoriesOpen = false"
    />
  </div>
</template>
