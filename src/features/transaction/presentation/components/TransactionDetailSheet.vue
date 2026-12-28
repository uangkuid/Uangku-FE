<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef } from 'vue'
import IconArrowUp from '@/core/designsystem/icons/IconArrowUp.vue'
import IconSwap from '@/core/designsystem/icons/IconSwap.vue'
import ShapeScallop from '@/core/designsystem/shapes/ShapeScallop.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import type { TransactionDetail } from '../transactionEntry'
import UnsyncedTag from './UnsyncedTag.vue'
import { formatLongDate } from '@/core/common/date'
import { formatDigits } from '@/core/common/rupiah'

const props = defineProps<{
  entry: TransactionDetail
  /** It did not open: it has no amount, and cannot be changed. */
  unreadable?: boolean
  /** That is because the member who wrote it is not verified on this device. */
  unverified?: boolean
  /** Why it cannot be changed although it opened; empty when it can. */
  locked?: string
  /** Why it can only be deleted for now. */
  editLocked?: string
  /** Only this device has it (see `UserTransaction`), and what that means for it. */
  unsynced?: 'pending' | 'failed'
  syncText?: string
  /** Who recorded it, for a family wallet's. */
  recordedBy?: string
  /** Masks the amount, as the screen behind it does. */
  hidden?: boolean
  /** The deletion is on its way. */
  removing?: boolean
  /** Why the deletion failed. */
  failure?: string
}>()

const emit = defineEmits<{
  close: []
  edit: []
  /** Send one that could not be synced again. */
  retry: []
  /** The deletion was confirmed. */
  remove: []
}>()

const isIncome = computed(() => props.entry.amount > 0)
const kind = computed(() =>
  props.entry.transfer ? 'transfer' : isIncome.value ? 'income' : 'expense',
)
const looks = {
  income: {
    name: 'Income',
    shape: 'text-success-container',
    amount: 'text-success',
    chip: 'bg-success-container text-on-success-container',
  },
  expense: {
    name: 'Expense',
    shape: 'text-error-container',
    amount: 'text-error',
    chip: 'bg-error-container text-on-error-container',
  },
  transfer: {
    name: 'Transfer',
    shape: 'text-primary-container',
    amount: 'text-primary',
    chip: 'bg-primary-container text-on-primary-container',
  },
}
const look = computed(() => looks[kind.value])
/** Its wallet, or both of a transfer's. */
const wallets = computed(() => {
  const { transfer, wallet, family } = props.entry
  if (!transfer) return [{ label: 'Wallet', wallet, family }]
  return [
    { label: 'From wallet', ...transfer.from },
    { label: 'To wallet', ...transfer.to },
  ]
})
const amount = computed(() =>
  props.hidden ? '••••••' : formatDigits(Math.abs(props.entry.amount)),
)

const confirming = ref(false)
const confirmId = useId()
const actions = useTemplateRef('actions')

/** Swaps the actions for the question or back, and follows with focus to the safe button. */
async function confirmDelete(ask: boolean) {
  confirming.value = ask
  await nextTick()
  actions.value?.querySelector('button')?.focus()
}

const rowClasses =
  'flex min-h-14 items-center justify-between gap-4 bg-surface-container-lowest py-2 pr-4 pl-5 first:rounded-t-corner-lg-inc last:rounded-b-corner-lg-inc rounded-list-inner'
</script>

<template>
  <OraModalSheet
    title="Transaction Detail"
    overline="Transactions"
    close-label="Close detail"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-4.5 px-6 pt-2 pb-4">
      <div
        v-if="unsynced"
        role="status"
        class="flex flex-col items-start gap-2 rounded-corner-lg bg-surface-container-high px-4 py-3 text-body-medium"
      >
        <UnsyncedTag :state="unsynced" />
        <span>{{ syncText }}</span>
        <OraButton v-if="unsynced === 'failed'" variant="tonal" size="s" @click="emit('retry')">
          Try again
        </OraButton>
      </div>
      <div
        v-if="!unreadable"
        class="relative flex flex-col gap-1 overflow-hidden rounded-corner-xl bg-surface-container-lowest px-6 py-5"
      >
        <ShapeScallop
          class="absolute -top-17.5 -right-17.5 size-45 opacity-50 origin-[50%_43%] animate-shape-spin motion-reduce:animate-none"
          :class="look.shape"
        />
        <span class="relative text-title-small font-semibold">Rp</span>
        <div
          class="relative flex items-baseline justify-between gap-3 font-display text-display-medium font-bold"
          :class="look.amount"
        >
          <span aria-hidden="true">
            {{ { income: '+', expense: '−', transfer: '' }[kind] }}
          </span>
          <span class="sr-only">
            {{ { income: 'plus', expense: 'minus', transfer: '' }[kind] }} Rp
          </span>
          <span class="tracking-[-0.5px] tabular-nums">{{ amount }}</span>
        </div>
      </div>

      <dl class="flex flex-col gap-0.75">
        <div v-if="!unreadable" :class="rowClasses">
          <dt class="text-body-large">Type</dt>
          <dd
            class="inline-flex h-8 items-center gap-1.5 rounded-full pr-3 pl-2 text-label-large"
            :class="look.chip"
          >
            <IconSwap v-if="kind === 'transfer'" class="size-4.5 rotate-90" />
            <IconArrowUp v-else class="size-4.5" :class="isIncome && 'rotate-180'" />
            {{ look.name }}
          </dd>
        </div>
        <div v-for="end in wallets" :key="end.label" :class="rowClasses">
          <dt class="flex-none text-body-large">{{ end.label }}</dt>
          <dd
            class="inline-flex h-10 items-center gap-2.5 rounded-field border border-outline-variant bg-surface pl-3.5 text-label-large"
            :class="end.family ? 'pr-1.5' : 'pr-3.5'"
          >
            {{ end.wallet }}
            <FamilyIcon v-if="end.family" />
          </dd>
        </div>
        <div v-if="kind !== 'transfer'" :class="rowClasses">
          <dt class="text-body-large">Category</dt>
          <dd class="text-title-small font-semibold">
            {{ [entry.categoryName, entry.subCategoryName].filter(Boolean).join(' · ') }}
          </dd>
        </div>
        <div :class="rowClasses">
          <dt class="text-body-large">Date</dt>
          <dd class="text-title-small font-semibold">{{ formatLongDate(entry.date) }}</dd>
        </div>
        <div v-if="recordedBy" :class="rowClasses">
          <dt class="text-body-large">Recorded by</dt>
          <dd class="min-w-0 truncate text-title-small font-semibold">{{ recordedBy }}</dd>
        </div>
      </dl>

      <div class="flex flex-col gap-2">
        <span class="pl-1 text-body-large">Notes</span>
        <div
          class="min-h-30 rounded-corner-lg border border-outline-variant bg-surface-container-lowest p-4 text-body-large whitespace-pre-wrap"
        >
          {{ entry.notes }}
        </div>
      </div>
    </div>

    <template #footer>
      <footer ref="actions" class="flex flex-col gap-3 px-6 pt-2 pb-6">
        <p v-if="failure" role="alert" class="px-1 text-body-medium font-semibold text-error">
          {{ failure }}
        </p>
        <p
          v-if="unreadable || locked"
          class="rounded-corner-lg bg-surface-container-high px-4 py-3 text-body-medium text-on-surface-variant"
        >
          {{
            unverified
              ? 'Verify the member who wrote this in the Family page’s settings to read and change it.'
              : locked && !unreadable
                ? locked
                : "This transaction can't be changed here, because it didn't open with your keys."
          }}
        </p>
        <div
          v-else-if="confirming"
          role="alertdialog"
          :aria-labelledby="confirmId"
          class="flex flex-col gap-3 rounded-corner-lg-inc bg-error-container p-4 text-on-error-container"
        >
          <span :id="confirmId" class="text-body-medium font-semibold">
            Delete this {{ look.name.toLowerCase() }} of Rp {{ amount }}?
            {{ kind === 'transfer' ? 'It goes from both wallets, and this' : 'This' }} can't be
            undone.
          </span>
          <div class="flex justify-end gap-2">
            <OraButton
              variant="text"
              class="text-on-error-container!"
              :disabled="removing"
              @click="confirmDelete(false)"
            >
              Keep it
            </OraButton>
            <OraButton
              class="bg-error! text-on-error!"
              :disabled="removing"
              @click="emit('remove')"
            >
              {{ removing ? 'Deleting…' : 'Delete' }}
            </OraButton>
          </div>
        </div>
        <template v-else>
          <p
            v-if="editLocked"
            class="rounded-corner-lg bg-surface-container-high px-4 py-3 text-body-medium text-on-surface-variant"
          >
            {{ editLocked }}
          </p>
          <div class="flex gap-2.5">
            <OraButton
              size="m"
              class="flex-1! bg-error-container! text-on-error-container!"
              @click="confirmDelete(true)"
            >
              Delete
            </OraButton>
            <OraButton v-if="!editLocked" size="m" class="flex-1!" @click="emit('edit')">
              {{ kind === 'transfer' ? 'Edit Transfer' : 'Edit Transaction' }}
            </OraButton>
          </div>
        </template>
      </footer>
    </template>
  </OraModalSheet>
</template>
