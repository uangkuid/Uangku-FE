<script setup lang="ts">
import IconWarningFilled from '@/core/designsystem/icons/IconWarningFilled.vue'

defineProps<{ title: string; text: string }>()
</script>

<!-- Says that the ledger and the wallets' balances differ, and what is known of the cause. -->
<template>
  <div
    role="status"
    class="flex gap-3 rounded-[20px] bg-warning-container p-4 text-on-warning-container"
  >
    <IconWarningFilled class="size-6 flex-none text-error" />
    <div class="flex min-w-0 flex-col gap-0.5">
      <p class="text-title-small font-semibold">{{ title }}</p>
      <p class="text-body-medium">{{ text }}</p>
    </div>
  </div>
</template>
