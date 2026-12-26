<script setup lang="ts">
import { computed, useSlots } from 'vue'
import OraButtonGroup from '@/core/designsystem/button-group/OraButtonGroup.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import IconChevronLeft from '@/core/designsystem/icons/IconChevronLeft.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import PeriodBar from '@/features/report/presentation/components/PeriodBar.vue'
import { PERIODS, type usePeriod } from '@/features/report/presentation/composables/usePeriod'
import type { Period } from '@/features/report/presentation/reportPeriod'
import type { Book } from '../../domain/buildLedger'

const props = defineProps<{
  period: ReturnType<typeof usePeriod>
  book: Book
  /** Without a family there is no book to choose. */
  hasFamily: boolean
  /** Only the period: an account that has the screen to itself. */
  periodOnly?: boolean
}>()

defineEmits<{ book: [book: Book]; period: [kind: Period] }>()

const books: { value: Book; label: string }[] = [
  { value: 'personal', label: 'Personal' },
  { value: 'family', label: 'Family' },
]
const isPhone = useIsPhone()
const slots = useSlots()
const hasChoices = computed(() => !props.periodOnly && (props.hasFamily || !!slots.default))
</script>

<!-- The choices over a screen of the ledger; its own go in the slot, before the book. -->
<template>
  <PeriodBar v-if="isPhone" :period="period" @select="$emit('period', $event)" />
  <div
    v-if="!isPhone || hasChoices"
    class="flex flex-wrap items-center justify-between gap-4 max-sm:flex-col max-sm:gap-3"
  >
    <div v-if="hasChoices" class="flex flex-wrap gap-4 max-sm:w-full max-sm:flex-col max-sm:gap-3">
      <slot />
      <OraButtonGroup
        v-if="hasFamily"
        label="Book"
        :fill="isPhone"
        :options="books"
        :selected="book"
        @select="$emit('book', $event)"
      />
    </div>
    <div v-if="!isPhone" class="ml-auto flex flex-wrap items-center gap-4">
      <div class="flex items-center gap-3">
        <OraIconButton
          :label="`Previous ${period.unit}`"
          :disabled="period.isFirst"
          class="bg-surface-container text-on-surface! disabled:opacity-38"
          @click="period.move(-1)"
        >
          <IconChevronLeft class="size-5!" />
        </OraIconButton>
        <span aria-live="polite" class="text-title-medium font-semibold whitespace-nowrap">
          {{ period.title }}
        </span>
        <OraIconButton
          :label="`Next ${period.unit}`"
          :disabled="period.isLast"
          class="bg-surface-container text-on-surface! disabled:opacity-38"
          @click="period.move(1)"
        >
          <IconChevronRight class="size-5!" />
        </OraIconButton>
      </div>
      <OraButtonGroup
        label="Period"
        :options="PERIODS"
        :selected="period.kind"
        @select="$emit('period', $event)"
      />
    </div>
  </div>
</template>
