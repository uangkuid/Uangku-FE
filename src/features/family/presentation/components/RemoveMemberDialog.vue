<script setup lang="ts">
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraDialog from '@/core/designsystem/dialog/OraDialog.vue'

defineProps<{ name: string }>()

defineEmits<{ close: []; confirm: [] }>()
</script>

<!-- Asks before a member is taken out of the family; whoever opens it does the removing. -->
<template>
  <OraDialog title="Remove from family?" @close="$emit('close')">
    {{ name }} loses access to the family and its wallets. What they already read stays with them;
    rotate the family key next to protect what comes after.
    <template #actions>
      <OraButton variant="outlined" @click="$emit('close')">Cancel</OraButton>
      <OraButton class="bg-error! text-on-error!" @click="$emit('confirm')">Remove</OraButton>
    </template>
  </OraDialog>
</template>
