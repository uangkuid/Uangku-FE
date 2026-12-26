<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import { balanceText, type AccountGroup } from '../ledgerView'

defineProps<{
  groups: AccountGroup[]
  /** The id of the account beside the list; without one, a row opens a page. */
  selected?: string
  /** "month", say. */
  unit: string
  linkTo: (accountId: string) => RouteLocationRaw
}>()
</script>

<template>
  <nav
    aria-label="Accounts"
    class="flex flex-col gap-3 rounded-card bg-surface-container-low px-2 pt-3 pb-2"
  >
    <section v-for="group in groups" :key="group.type" :aria-label="group.title">
      <div class="flex items-center justify-between gap-2 px-4 pt-2 pb-2">
        <h2 class="text-title-small font-semibold">{{ group.title }}</h2>
        <span class="text-body-small text-on-surface-variant">
          {{ group.ofPeriod ? `This ${unit}` : 'Balance' }}
        </span>
      </div>
      <ul class="flex flex-col gap-0.75">
        <li v-for="row in group.rows" :key="row.account.id" class="group">
          <RouterLink
            :to="linkTo(row.account.id)"
            :replace="selected !== undefined"
            :aria-current="row.account.id === selected ? 'page' : undefined"
            class="state-layer focus-ring flex items-center gap-3 rounded-list-inner bg-surface-container-lowest group-first:rounded-t-list-outer group-last:rounded-b-list-outer aria-[current=page]:bg-secondary-container aria-[current=page]:text-on-secondary-container"
            :class="selected === undefined ? 'min-h-14 px-4 py-2' : 'min-h-12 px-3 py-2'"
          >
            <span class="min-w-0 flex-1 truncate text-body-medium font-medium">{{ row.name }}</span>
            <span class="text-body-medium font-semibold whitespace-nowrap tabular-nums">
              {{ balanceText(row.amount) }}
            </span>
            <IconChevronRight v-if="selected === undefined" class="size-5 flex-none" />
          </RouterLink>
        </li>
      </ul>
    </section>
  </nav>
</template>
