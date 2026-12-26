<script setup lang="ts">
import { computed } from 'vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import { connection } from '@/core/network/connection'
import { applyUpdate, updateReady } from './serviceWorker'

const connectionText = computed(() => {
  switch (connection.value) {
    case 'offline':
      return "You're offline. Reconnect to see the latest and save changes."
    case 'unreachable':
      return "We can't reach Orata right now. Trying again…"
    default:
      return ''
  }
})
</script>

<!-- What concerns the whole app, above every screen: the connection, and a new version. -->
<template>
  <div
    class="flex flex-col gap-2 px-4 not-has-[[data-notice]]:hidden"
    :class="(connectionText || updateReady) && 'pt-4 pb-2'"
  >
    <!-- Always there: a screen reader only announces what changes inside it. -->
    <div role="status">
      <OraBanner v-if="connectionText" data-notice tone="warning">{{ connectionText }}</OraBanner>
    </div>
    <OraBanner v-if="updateReady" data-notice role="status">
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span>A new version of Orata is ready. Reloading locks your data again.</span>
        <span class="-my-1.5 flex">
          <OraButton variant="text" class="text-on-info-container!" @click="updateReady = false">
            Later
          </OraButton>
          <OraButton variant="text" class="text-on-info-container!" @click="applyUpdate">
            Reload
          </OraButton>
        </span>
      </div>
    </OraBanner>
  </div>
</template>
