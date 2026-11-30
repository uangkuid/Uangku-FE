<script setup lang="ts">
import OraHeaderActions from '@/components/layout/OraHeaderActions.vue'
import OraPageShell from '@/components/layout/OraPageShell.vue'
import { useIsPhone } from '@/components/ui/shared/useIsPhone'

defineProps<{
  /**
   * Makes the screen a destination of the navigation: on a phone it keeps an app bar with this
   * title, the panel above the content and the bottom navigation. Without it, a phone shows only the
   * step's content.
   */
  phoneTitle?: string
}>()

const isPhone = useIsPhone()
</script>

<!--
  The two columns of the screens that create or join a family: a `panel` beside the content, under the
  app's header actions. Between a phone and `lg` (not covered by the design) the content comes first.
-->
<template>
  <OraPageShell :bare="!phoneTitle" no-fab>
    <main
      class="grid min-w-0 flex-1 grid-rows-[auto_1fr] gap-6 px-4 py-6 max-sm:flex max-sm:flex-col max-sm:gap-4 max-sm:pt-3 sm:px-10 lg:grid-cols-2"
      :class="phoneTitle && 'max-sm:pb-8'"
    >
      <OraHeaderActions v-if="!isPhone" class="justify-self-end lg:col-span-2" />
      <div v-else-if="phoneTitle" class="flex items-center justify-between gap-2">
        <span class="font-display text-title-large font-bold">{{ phoneTitle }}</span>
        <OraHeaderActions />
      </div>
      <div v-if="!isPhone || phoneTitle" class="flex min-w-0 flex-col sm:max-lg:order-2">
        <slot name="panel" />
      </div>
      <section
        class="flex min-w-0 items-center justify-center max-sm:items-stretch lg:p-6"
        :class="!phoneTitle && 'max-sm:flex-1'"
      >
        <div class="flex w-full max-w-115 flex-col gap-6 max-sm:max-w-none max-sm:gap-4">
          <slot />
        </div>
      </section>
    </main>
  </OraPageShell>
</template>
