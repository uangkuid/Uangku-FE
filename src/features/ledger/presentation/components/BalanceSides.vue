<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import type { BalanceSide } from '../statementView'

defineProps<{
  sides: BalanceSide[]
  /** One under the other instead of side by side. */
  compact: boolean
  /** Null is the net profit. */
  linkTo: (accountId: string | null) => RouteLocationRaw
}>()
</script>

<!-- What there is, and where it came from: both add up to the same. -->
<template>
  <div class="grid items-start gap-4" :class="!compact && 'grid-cols-2'">
    <section
      v-for="side in sides"
      :key="side.title"
      :aria-label="side.title"
      class="flex min-w-0 flex-col gap-4 rounded-card bg-surface-container-low p-2"
    >
      <div
        class="flex min-h-14 items-center justify-between gap-3 rounded-[24px] bg-primary-container px-4 text-title-medium font-semibold text-on-primary-container"
      >
        <h3>{{ side.title }}</h3>
        <p class="whitespace-nowrap tabular-nums">{{ side.total }}</p>
      </div>
      <ul class="flex flex-col gap-0.75">
        <li v-for="row in side.rows" :key="row.accountId ?? 'net-profit'" class="group">
          <RouterLink
            :to="linkTo(row.accountId)"
            class="state-layer focus-ring flex items-center gap-2 rounded-list-inner bg-surface-container-lowest px-4 py-2 group-first:rounded-t-list-outer group-last:rounded-b-list-outer"
            :class="row.note ? 'min-h-16' : compact ? 'min-h-14' : 'min-h-12'"
          >
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="truncate text-body-medium font-medium">{{ row.name }}</span>
              <span v-if="row.note" class="text-body-small text-on-surface-variant">
                {{ row.note }}
              </span>
            </span>
            <span class="text-body-medium font-semibold whitespace-nowrap tabular-nums">
              {{ row.amount }}
            </span>
            <IconChevronRight class="size-5 flex-none" />
          </RouterLink>
        </li>
      </ul>
    </section>
  </div>
</template>
