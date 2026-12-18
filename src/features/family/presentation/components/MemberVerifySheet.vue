<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { familyKeyUseCases } from '@/features/family/di'
import type { MemberSafetyNumber } from '@/features/family/domain/model/familyKeys'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { safetyNumberGroups } from '@/features/family/presentation/memberName'

const props = defineProps<{
  userId: string
  /** What to call them, for the text. */
  name: string
}>()

const emit = defineEmits<{
  close: []
  /** The user said the numbers match: their keys are verified on this device. */
  verified: []
}>()

const number = ref<MemberSafetyNumber | null>(null)
const error = ref('')
const loading = ref(true)

onMounted(async () => {
  try {
    number.value = await familyKeyUseCases.memberSafetyNumber(props.userId)
  } catch (failure) {
    error.value = familyErrorCopy(failure, 'read their safety number')
  } finally {
    loading.value = false
  }
})

const groups = computed(() => safetyNumberGroups(number.value?.safetyNumber ?? ''))

function confirm() {
  if (!number.value) return
  // False: the keys pinned now are not the ones this number was read for; read it again.
  if (familyKeyUseCases.confirmSafetyNumber(props.userId, number.value.safetyNumber)) {
    emit('verified')
    emit('close')
  } else {
    error.value = 'Their keys changed while you were looking. Close this and open it again.'
  }
}
</script>

<!--
  Compares a member's safety number in person before their keys are trusted: for wrapping the family
  key for them and for reading what they signed (no design yet, a plain sheet).
-->
<template>
  <OraModalSheet title="Verify member" overline="Family" @close="emit('close')">
    <div class="flex flex-col gap-5 px-7 pt-2 pb-6">
      <p class="text-body-large text-on-surface-variant">
        Ask {{ name }} to open their safety number for you, in person or on a call you trust, and
        check that the numbers below are the same. If they are not, do not continue.
      </p>
      <p v-if="loading" role="status" class="text-body-medium text-on-surface-variant">
        Reading their keys…
      </p>
      <p
        v-else-if="number?.status === 'changed'"
        role="alert"
        class="rounded-corner-lg bg-error-container px-4 py-3 text-body-medium text-on-error-container"
      >
        {{ name }}'s keys are not the ones you verified before. Compare the numbers again, and be
        careful.
      </p>
      <ol
        v-if="number"
        aria-label="Safety number"
        class="grid grid-cols-3 gap-x-4 gap-y-2 rounded-corner-xl bg-surface-container-low px-5 py-4 font-mono text-title-medium tabular-nums"
      >
        <li v-for="(group, index) in groups" :key="index">{{ group }}</li>
      </ol>
      <p v-if="error" role="alert" class="text-body-medium text-error">{{ error }}</p>
    </div>

    <template #footer>
      <footer class="flex gap-3 bg-surface-container px-6 pt-4 pb-6">
        <OraButton variant="text" size="m" class="flex-1" @click="emit('close')">Cancel</OraButton>
        <OraButton size="m" class="flex-1" :disabled="!number" @click="confirm">
          The numbers match
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
