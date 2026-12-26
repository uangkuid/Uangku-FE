<script setup lang="ts">
import OraButtonGroup from '@/core/designsystem/button-group/OraButtonGroup.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import IconChevronLeft from '@/core/designsystem/icons/IconChevronLeft.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import { PERIODS, type usePeriod } from '../composables/usePeriod'
import type { Period } from '../reportPeriod'

defineProps<{ period: ReturnType<typeof usePeriod> }>()

defineEmits<{ select: [kind: Period] }>()
</script>

<!-- A phone gives the period its own row, between the arrows. -->
<template>
  <div class="flex items-center gap-2">
    <OraIconButton
      :label="`Previous ${period.unit}`"
      :disabled="period.isFirst"
      class="bg-surface-container text-on-surface! disabled:opacity-38"
      @click="period.move(-1)"
    >
      <IconChevronLeft class="size-5!" />
    </OraIconButton>
    <OraButtonGroup
      label="Period"
      fill
      class="min-w-0 flex-1"
      :options="PERIODS"
      :selected="period.kind"
      @select="$emit('select', $event)"
    />
    <OraIconButton
      :label="`Next ${period.unit}`"
      :disabled="period.isLast"
      class="bg-surface-container text-on-surface! disabled:opacity-38"
      @click="period.move(1)"
    >
      <IconChevronRight class="size-5!" />
    </OraIconButton>
  </div>
</template>
