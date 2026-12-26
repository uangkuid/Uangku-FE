<script setup lang="ts">
import { useId, useTemplateRef } from 'vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { useModalFocus } from '@/core/designsystem/shared/useModalFocus'
import type { NavPanel } from '@/core/layout/navPanels'
import OraNavPanelItems from '@/core/layout/OraNavPanelItems.vue'

defineProps<{ panel: NavPanel; current?: RouteLocationNormalizedLoaded }>()

const emit = defineEmits<{ close: [] }>()

const titleId = useId()
const root = useTemplateRef('root')
useModalFocus(root, () => emit('close'))

function onChoice(event: MouseEvent) {
  if ((event.target as Element).closest('a')) emit('close')
}
</script>

<!--
  M3 modal navigation drawer, for `OraOverlay`: the screens of the current section where the panel
  has no room. Escape, the scrim and a choice ask to close it.
-->
<template>
  <div ref="root" class="fixed inset-0 z-40 overflow-clip">
    <div
      aria-hidden="true"
      data-testid="scrim"
      class="absolute inset-0 bg-scrim opacity-32 [transition:opacity_var(--motion-slow-effects)] starting:opacity-0 sheet-leaving:opacity-0"
      @click="emit('close')"
    ></div>
    <section
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
      class="absolute inset-y-0 left-0 w-80 max-w-[calc(100%-56px)] overflow-y-auto rounded-r-[24px] bg-surface-container px-3 pt-[max(28px,env(safe-area-inset-top))] pb-4 outline-none [transition:translate_var(--motion-default-spatial)] starting:-translate-x-full sheet-leaving:-translate-x-full"
    >
      <!-- Closed before the link navigates: an open overlay holds a navigation back. -->
      <nav :aria-labelledby="titleId" class="flex flex-col gap-0.5" @click.capture="onChoice">
        <OraNavPanelItems :panel="panel" :current="current" :title-id="titleId" />
      </nav>
    </section>
  </div>
</template>
