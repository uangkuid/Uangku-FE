<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import type { Statement, StatementGroup } from '../statementView'

const props = defineProps<{
  statement: Statement
  /** One amount per account, with the others under it, instead of columns. */
  compact: boolean
  linkTo: (accountId: string) => RouteLocationRaw
}>()

const rowsOf = ({ rows, total }: StatementGroup) => (total ? [...rows, total] : rows)
/**
 * Every row shares the columns, which grow with the largest amount in them (the first and last hold
 * the row's own padding).
 */
const template = computed(
  () => `minmax(0,1fr) repeat(${props.statement.columns.length}, minmax(136px,auto)) 36px`,
)
const line = 'col-span-full grid grid-cols-subgrid'
</script>

<!-- Accounts in groups, with a total under all of them. An account opens its entries. -->
<template>
  <div
    :class="compact ? 'flex flex-col gap-4' : 'grid gap-x-3 gap-y-4'"
    :style="compact ? undefined : { gridTemplateColumns: template }"
  >
    <!-- The rows are links, so that a table's roles would be lost: each amount names its column. -->
    <div
      v-if="!compact"
      aria-hidden="true"
      class="px-4 text-label-medium font-semibold text-on-surface-variant"
      :class="line"
    >
      <span>Account</span>
      <span v-for="column in statement.columns" :key="column" class="text-right">{{ column }}</span>
    </div>

    <section
      v-for="group in statement.groups"
      :key="group.title"
      :aria-label="group.title"
      class="gap-y-2"
      :class="compact ? 'flex flex-col' : line"
    >
      <div class="col-span-full flex items-center justify-between gap-2 px-4">
        <h3 class="text-title-small font-semibold">{{ group.title }}</h3>
        <span v-if="compact" class="text-body-small text-on-surface-variant">
          {{ statement.caption }}
        </span>
      </div>
      <ul class="gap-y-0.75" :class="compact ? 'flex flex-col' : line">
        <li
          v-for="row in rowsOf(group)"
          :key="row.accountId ?? 'total'"
          class="group"
          :class="!compact && line"
        >
          <component
            :is="row.accountId ? RouterLink : 'div'"
            v-bind="row.accountId ? { to: linkTo(row.accountId) } : {}"
            class="items-center rounded-list-inner px-4 text-body-medium tabular-nums group-first:rounded-t-list-outer group-last:rounded-b-list-outer"
            :class="[
              compact ? 'flex gap-2 py-3' : [line, 'min-h-12 py-2'],
              row.accountId
                ? 'state-layer focus-ring bg-surface-container-lowest'
                : 'bg-surface-container font-semibold',
            ]"
          >
            <template v-if="compact">
              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="flex items-baseline justify-between gap-2">
                  <span class="min-w-0 truncate" :class="row.accountId && 'font-medium'">
                    {{ row.name }}
                  </span>
                  <span class="font-semibold whitespace-nowrap">{{ row.main }}</span>
                </span>
                <span
                  v-for="note in row.notes"
                  :key="note"
                  class="text-body-small font-normal text-on-surface-variant"
                  :class="statement.strong === 0 && 'text-right'"
                >
                  {{ note }}
                </span>
              </span>
            </template>
            <template v-else>
              <span class="truncate" :class="row.accountId && 'font-medium'">{{ row.name }}</span>
              <span
                v-for="(cell, index) in row.cells"
                :key="index"
                class="text-right whitespace-nowrap"
                :class="index === statement.strong && 'font-semibold'"
              >
                <span class="sr-only">{{ statement.columns[index] }} </span>{{ cell }}
              </span>
            </template>
            <IconChevronRight v-if="row.accountId" class="size-5 flex-none" />
            <span v-else-if="compact" aria-hidden="true" class="w-5 flex-none"></span>
          </component>
        </li>
      </ul>
    </section>

    <div
      v-if="compact"
      class="flex flex-col gap-1 rounded-[20px] bg-primary-container p-4 text-body-medium text-on-primary-container tabular-nums"
    >
      <h3 class="text-title-small font-semibold">{{ statement.total.name }}</h3>
      <p
        v-for="{ label, amount } in statement.total.lines"
        :key="label"
        class="flex justify-between gap-3"
      >
        <span>{{ label }}</span>
        <span class="font-semibold whitespace-nowrap">{{ amount }}</span>
      </p>
    </div>
    <div
      v-else
      class="min-h-14 items-center rounded-[20px] bg-primary-container px-4 text-title-small font-semibold text-on-primary-container tabular-nums"
      :class="line"
    >
      <h3>{{ statement.total.name }}</h3>
      <p
        v-for="(cell, index) in statement.total.cells"
        :key="index"
        class="text-right whitespace-nowrap"
      >
        <template v-if="cell">
          <span class="sr-only">{{ statement.columns[index] }} </span>{{ cell }}
        </template>
      </p>
    </div>
  </div>
</template>
