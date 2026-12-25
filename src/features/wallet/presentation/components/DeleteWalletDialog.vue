<script setup lang="ts">
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraDialog from '@/core/designsystem/dialog/OraDialog.vue'

defineProps<{
  walletName: string
  family: boolean
}>()

const emit = defineEmits<{
  close: []
  confirm: []
}>()
</script>

<template>
  <OraDialog title="Delete wallet?" @close="emit('close')">
    We’ll ask our team to delete “{{ walletName }}”<template v-if="family">
      for everyone who shares it</template
    >. Once they approve it, the wallet is gone for good.
    <strong class="font-semibold text-on-surface">This can’t be undone.</strong>

    <template #actions>
      <OraButton variant="outlined" @click="emit('close')">Cancel</OraButton>
      <OraButton class="bg-error! text-on-error!" @click="emit('confirm')">Delete wallet</OraButton>
    </template>
  </OraDialog>
</template>
