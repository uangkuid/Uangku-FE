<script setup lang="ts">
import IconMenu from '@/core/designsystem/icons/IconMenu.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import { useNavPanel } from '@/core/layout/navPanels'
import OraNavDrawer from '@/core/layout/OraNavDrawer.vue'

const isPhone = useIsPhone()
const { route, panel, fits } = useNavPanel()
const drawer = useOverlay()
</script>

<!-- Opens the section's panel as a drawer, from the heading of a screen that has no room for it. -->
<template>
  <OraIconButton
    v-if="panel && (isPhone || !fits)"
    :label="`${panel.title} menu`"
    aria-haspopup="dialog"
    class="-ml-2 text-on-surface!"
    @click="drawer.open()"
  >
    <IconMenu />
  </OraIconButton>
  <OraOverlay>
    <OraNavDrawer
      v-if="drawer.isOpen && panel"
      :panel="panel"
      :current="route?.name"
      @close="drawer.close()"
    />
  </OraOverlay>
</template>
