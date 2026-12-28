<script setup lang="ts">
import { computed } from 'vue'
import IconDownload from '@/core/designsystem/icons/IconDownload.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import { installApp, installWay } from '@/core/platform/installApp'
import { useOutboxStore } from '@/features/transaction/presentation/stores/outbox'

const outbox = useOutboxStore()
/** On an iPhone the installed app starts without any data, so what is not synced has to go first. */
const way = computed(() => {
  const found = installWay()
  return found === 'share' && (!outbox.loaded || outbox.entries.length) ? null : found
})
</script>

<!--
  My Account: puts the app on the home screen, where the browser is less likely to clear what it keeps
  to work without a connection. Nothing when it is there already, or the browser cannot.
-->
<template>
  <OraList v-if="way">
    <OraListItem v-if="way === 'prompt'" as="button" class="w-full" @click="installApp()">
      <template #leading><IconDownload class="size-6 text-on-surface-variant" /></template>
      <template #headline>Install Orata</template>
      <template #supporting>Keeps what you record offline safer than a browser tab.</template>
    </OraListItem>
    <OraListItem v-else>
      <template #leading><IconDownload class="size-6 text-on-surface-variant" /></template>
      <template #headline>Add Orata to your Home Screen</template>
      <template #supporting>
        Your browser can clear a website’s data after a week without a visit. Tap Share, then Add to
        Home Screen, and sign in there.
      </template>
    </OraListItem>
  </OraList>
</template>
