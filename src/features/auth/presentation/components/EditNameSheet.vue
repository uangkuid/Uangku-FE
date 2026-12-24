<script setup lang="ts">
import { onMounted, onUnmounted, ref, useId, useTemplateRef } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import IconUser from '@/core/designsystem/icons/IconUser.vue'
import OraSheet from '@/core/designsystem/sheet/OraSheet.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '@/features/auth/di'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'

const emit = defineEmits<{ close: [] }>()

const session = useSessionStore()
const titleId = useId()
const formId = useId()
const fieldId = useId()
const root = useTemplateRef('root')
const name = ref(session.user?.name ?? '')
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
  const wanted = name.value.trim()
  if (!wanted) {
    nameError.value = 'Name is required'
    return
  }
  if (wanted === session.user?.name) {
    emit('close')
    return
  }
  busy.value = true
  failure.value = ''
  try {
    // The session store shows the new name as soon as the server accepts it.
    await authUseCases.updateName(wanted)
    emit('close')
  } catch (error) {
    failure.value = authErrorMessage(reasonOf(error))
  } finally {
    busy.value = false
  }
}
</script>

<!--
  Personal Settings: the account's name, a sheet stacked over My Account like the photo crop. No
  design yet. The name a family sees is another one, sealed to the family key.
-->
<template>
  <div ref="root" class="fixed inset-0 z-50 overflow-clip" @keydown.esc.stop="emit('close')">
    <!-- Dims My Account a little more; clicking anywhere outside the sheet goes back. -->
    <div
      aria-hidden="true"
      data-testid="scrim"
      class="absolute inset-0 bg-scrim opacity-8 [transition:opacity_var(--motion-slow-effects)] starting:opacity-0 sheet-leaving:opacity-0"
      @click="emit('close')"
    ></div>

    <OraSheet
      :title-id="titleId"
      title="Personal Settings"
      overline="My Account"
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
          label="Name"
          autocomplete="name"
          placeholder="Enter your name"
          required
          :error="nameError"
          :supporting-text="
            session.user?.family ? 'The name your family sees does not change.' : undefined
          "
          @update:model-value="nameError = ''"
        >
          <template #icon><IconUser /></template>
        </OraTextField>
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
