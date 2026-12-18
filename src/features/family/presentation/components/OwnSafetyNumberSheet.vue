<script setup lang="ts">
import { onMounted, ref } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { familyKeyUseCases } from '@/features/family/di'
import SafetyNumberGrid from '@/features/family/presentation/components/SafetyNumberGrid.vue'

const emit = defineEmits<{ close: [] }>()

const safetyNumber = ref('')
const error = ref('')
const loading = ref(true)

onMounted(async () => {
  try {
    safetyNumber.value = (await familyKeyUseCases.ownSafetyNumber()).safetyNumber
  } catch {
    error.value = "Couldn't read your safety number. Sign in again and try once more."
  } finally {
    loading.value = false
  }
})
</script>

<!--
  The user's own safety number, made from their own keys on this device, for an admin to compare
  before giving them the family key. It needs no family key, so it opens while the family is locked.
-->
<template>
  <OraModalSheet title="My safety number" overline="Family" @close="emit('close')">
    <div class="flex flex-col gap-5 px-7 pt-2 pb-6">
      <p class="text-body-large text-on-surface-variant">
        Show this to the admin who is about to give you the family key, in person or on a call you
        trust. They compare it with the number on their screen: if they differ, do not continue.
      </p>
      <p v-if="loading" role="status" class="text-body-medium text-on-surface-variant">
        Reading your keys…
      </p>
      <SafetyNumberGrid v-else-if="safetyNumber" :safety-number="safetyNumber" />
      <p v-if="error" role="alert" class="text-body-medium text-error">{{ error }}</p>
    </div>

    <template #footer>
      <footer class="bg-surface-container px-6 pt-4 pb-6">
        <OraButton size="m" class="w-full" @click="emit('close')">Done</OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
