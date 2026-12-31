<script setup lang="ts">
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraDialog from '@/core/designsystem/dialog/OraDialog.vue'

defineEmits<{ close: []; confirm: [] }>()
</script>

<!-- Asks before the remembered account leaves this device; whoever opens it does the removing. -->
<template>
  <OraDialog title="Remove this account?" @close="$emit('close')">
    Your name, email and any saved Secret Key are deleted from this device. Your account and data
    stay. To sign in again, you may need your Secret Key.
    <template #actions>
      <OraButton variant="outlined" @click="$emit('close')">Cancel</OraButton>
      <OraButton class="bg-error! text-on-error!" @click="$emit('confirm')">Remove</OraButton>
    </template>
  </OraDialog>
</template>
