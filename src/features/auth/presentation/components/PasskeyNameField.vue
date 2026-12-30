<script setup lang="ts">
import { useId } from 'vue'
import IconPasskey from '@/core/designsystem/icons/IconPasskey.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'

defineProps<{ error: string; readonly: boolean }>()

const name = defineModel<string>({ required: true })
const id = useId()
</script>

<template>
  <OraTextField
    :id="id"
    v-model="name"
    label="Name"
    autocomplete="off"
    required
    :readonly="readonly"
    :error="error"
  >
    <template #icon><IconPasskey /></template>
  </OraTextField>
</template>
