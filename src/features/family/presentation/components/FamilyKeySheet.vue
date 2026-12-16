<script setup lang="ts">
import { ref, useId } from 'vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { useFamilyStore } from '@/features/family/presentation/stores/family'

defineProps<{
  /** Takes focus once a key is entered, since the control that opened the sheet goes with the lock. */
  returnFocus?: HTMLElement | null
}>()

const emit = defineEmits<{ close: [] }>()

const family = useFamilyStore()
const fieldId = useId()
const key = ref('')
const error = ref('')
const busy = ref(false)

async function save() {
  if (busy.value) return
  if (!key.value.trim()) {
    error.value = 'Enter your Family Secret Key.'
    return
  }
  busy.value = true
  try {
    await family.unlockWithSecret(key.value)
    emit('close')
  } catch (failure) {
    error.value = familyErrorCopy(failure, 'open the family')
  } finally {
    busy.value = false
  }
}
</script>

<!--
  Asks for the Family Secret Key that opens the family on this device (`Side Sheet/Family Key`,
  `Bottom Sheet/Family Key`). The key is checked against the family's own wrap and never stored.
-->
<template>
  <OraModalSheet
    title="Family Key"
    overline="Family"
    :return-focus="returnFocus"
    @close="emit('close')"
  >
    <form
      id="family-key-form"
      novalidate
      class="flex flex-col gap-5 px-7 pt-2 pb-6"
      @submit.prevent="save"
    >
      <p class="text-body-large text-on-surface-variant">
        Your Family Key is required to access family-related data, including transactions and
        wallets. Without it, this information cannot be displayed. Please enter your Family Key to
        unlock this feature.
      </p>
      <OraTextField
        :id="fieldId"
        v-model="key"
        label="Secret Key"
        required
        :error="error"
        type="password"
        autocomplete="off"
        placeholder="Enter your Family Secret Key"
        data-autofocus
        @update:model-value="error = ''"
      >
        <template #icon><IconKey /></template>
      </OraTextField>
    </form>

    <template #footer>
      <footer class="bg-surface-container px-6 pt-4 pb-6">
        <OraButton type="submit" form="family-key-form" size="m" class="w-full" :disabled="busy">
          {{ busy ? 'Opening…' : 'Save' }}
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
