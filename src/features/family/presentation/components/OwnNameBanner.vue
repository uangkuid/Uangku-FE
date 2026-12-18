<script setup lang="ts">
import { ref, useId } from 'vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import { useSessionStore } from '@/core/session/sessionStore'

const NAME_LIMIT = 30

const family = useFamilyStore()
const session = useSessionStore()
const fieldId = useId()
const name = ref(session.user?.name ?? '')
const error = ref('')
const busy = ref(false)

async function save() {
  if (busy.value) return
  if (!name.value.trim()) {
    error.value = 'Enter the name your family will see.'
    return
  }
  busy.value = true
  try {
    await family.saveOwnName(name.value)
  } catch (failure) {
    error.value = familyErrorCopy(failure, 'save your name')
  } finally {
    busy.value = false
  }
}
</script>

<!-- Shown while the user has no name the others will accept (`nameNeeded`). -->
<template>
  <OraBanner tone="info" class="items-start">
    <form class="flex w-full flex-col gap-3" novalidate @submit.prevent="save">
      <span class="text-body-medium">
        Your family can't see your name yet. Choose the name they should know you by.
      </span>
      <div class="flex items-start gap-3">
        <OraTextField
          :id="fieldId"
          v-model="name"
          label="Your name"
          :maxlength="NAME_LIMIT"
          :error="error"
          class="flex-1"
          @update:model-value="error = ''"
        />
        <OraButton type="submit" size="m" :disabled="busy">{{
          busy ? 'Saving…' : 'Save'
        }}</OraButton>
      </div>
    </form>
  </OraBanner>
</template>
