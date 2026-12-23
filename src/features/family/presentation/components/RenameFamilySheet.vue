<script setup lang="ts">
import { onMounted, onUnmounted, ref, useId, useTemplateRef } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraSheet from '@/core/designsystem/sheet/OraSheet.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { useFamilyStore } from '@/features/family/presentation/stores/family'

const NAME_LIMIT = 30

const emit = defineEmits<{ close: []; renamed: [] }>()

const family = useFamilyStore()
const titleId = useId()
const formId = useId()
const fieldId = useId()
const root = useTemplateRef('root')
const current = family.details?.name
const name = ref(current?.state === 'shown' ? current.text : '')
const nameError = ref('')
const busy = ref(false)
const failure = ref('')

// Focus goes to the field, and returns to the row that opened the sheet on close.
const opener = document.activeElement as HTMLElement | null
onMounted(() => root.value?.querySelector('input')?.focus({ preventScroll: true }))
onUnmounted(() => {
  if (opener?.isConnected) opener.focus({ preventScroll: true })
})

async function save() {
  if (busy.value) return
  if (!name.value.trim()) {
    nameError.value = 'Enter a family name.'
    return
  }
  busy.value = true
  failure.value = ''
  try {
    await family.rename(name.value)
    emit('renamed')
    emit('close')
  } catch (error) {
    failure.value = familyErrorCopy(error, 'rename the family')
  } finally {
    busy.value = false
  }
}
</script>

<!-- The family's name, a sheet stacked over its settings like the photo crop over My Account. -->
<template>
  <div ref="root" class="fixed inset-0 z-50 overflow-clip" @keydown.esc.stop="emit('close')">
    <!-- Dims the settings a little more; clicking anywhere outside the sheet goes back. -->
    <div
      aria-hidden="true"
      data-testid="scrim"
      class="absolute inset-0 bg-scrim opacity-8 [transition:opacity_var(--motion-slow-effects)] starting:opacity-0 sheet-leaving:opacity-0"
      @click="emit('close')"
    ></div>

    <OraSheet
      :title-id="titleId"
      title="Family name"
      overline="Edit family"
      tabindex="-1"
      class="w-[min(460px,calc(100%-32px))] outline-none [transition:translate_var(--motion-default-spatial),transform_var(--motion-default-spatial)] max-sm:h-[calc(100%-64px)] max-sm:max-h-[calc(100%-64px)]! max-sm:starting:translate-y-full max-sm:sheet-leaving:translate-y-full sm:starting:translate-x-[calc(100%+32px)] sm:sheet-leaving:translate-x-[calc(100%+32px)]"
      @dismiss="emit('close')"
    >
      <span
        aria-hidden="true"
        class="absolute top-1/2 left-2 -mt-5 h-10 w-1 rounded-full bg-outline-variant max-sm:hidden"
      ></span>

      <form
        :id="formId"
        class="flex flex-col gap-3 px-7 pt-2 pb-6"
        novalidate
        @submit.prevent="save"
      >
        <OraTextField
          :id="fieldId"
          v-model="name"
          label="Family name"
          :maxlength="NAME_LIMIT"
          :error="nameError"
          @update:model-value="nameError = ''"
        />
        <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>
      </form>

      <template #footer>
        <footer class="flex gap-3 px-6 pt-4 pb-6 *:flex-1">
          <OraButton
            variant="outlined"
            size="m"
            class="border-outline!"
            :disabled="busy"
            @click="emit('close')"
          >
            Cancel
          </OraButton>
          <OraButton type="submit" size="m" :form="formId" :disabled="busy" :aria-busy="busy">
            {{ busy ? 'Saving…' : 'Save' }}
          </OraButton>
        </footer>
      </template>
    </OraSheet>
  </div>
</template>
