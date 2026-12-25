<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId, useTemplateRef } from 'vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import IconInfo from '@/core/designsystem/icons/IconInfo.vue'
import OraSheet from '@/core/designsystem/sheet/OraSheet.vue'
import { useIncomeDay } from '@/features/auth/presentation/composables/useIncomeDay'
import IncomeDayPicker from './IncomeDayPicker.vue'

const emit = defineEmits<{ close: [] }>()

const titleId = useId()
const formId = useId()
const root = useTemplateRef('root')
const {
  load,
  save: saveDay,
  dismissFailure,
  stored,
  loading,
  loadFailure,
  pending: busy,
  failure,
  unsaved,
} = useIncomeDay()
const picked = ref<number | null>(unsaved.value ?? null)

// Focus goes to the sheet, and returns to the row that opened it on close.
const opener = document.activeElement as HTMLElement | null
onMounted(async () => {
  root.value?.querySelector<HTMLElement>('[tabindex="-1"]')?.focus({ preventScroll: true })
  await load()
})
onUnmounted(() => {
  dismissFailure()
  if (opener?.isConnected) opener.focus({ preventScroll: true })
})

/** The day shown: the user's pick, else the saved one, else the 1st, a calendar month. */
const shown = computed({
  get: () =>
    picked.value ?? (stored.value?.state === 'set' ? stored.value.day : stored.value ? 1 : null),
  set: (day) => (picked.value = day),
})

async function save() {
  if (busy.value || !stored.value || shown.value === null) return
  if (stored.value.state === 'set' && stored.value.day === shown.value) {
    emit('close')
    return
  }
  if (await saveDay(shown.value)) emit('close')
}
</script>

<!--
  Date Settings: the day of the month the user is paid, a sheet stacked over My Account like
  Personal Settings.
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
      title="Date Settings"
      overline="My Account"
      tabindex="-1"
      class="w-[min(460px,calc(100%-32px))] outline-none [transition:translate_var(--motion-default-spatial),transform_var(--motion-default-spatial)] max-sm:h-[calc(100%-64px)] max-sm:max-h-[calc(100%-64px)]! max-sm:starting:translate-y-full max-sm:sheet-leaving:translate-y-full sm:starting:translate-x-[calc(100%+32px)] sm:sheet-leaving:translate-x-[calc(100%+32px)]"
      @dismiss="emit('close')"
    >
      <span
        aria-hidden="true"
        class="absolute top-1/2 left-2 -mt-5 h-10 w-1 rounded-full bg-outline-variant max-sm:hidden"
      ></span>

      <form :id="formId" class="flex flex-col gap-5 px-7 pt-2 pb-6" @submit.prevent="save">
        <OraBanner tone="info" class="flex gap-3 border border-l-4 border-on-info-container/60">
          <IconInfo class="size-6 flex-none" />
          <div class="flex flex-col gap-1">
            <h3 class="text-title-medium">Set Your Income Date</h3>
            <p class="font-normal">
              Stay on top of your finances! Pick the day you usually get paid so your reports stay
              accurate and hassle-free.
            </p>
          </div>
        </OraBanner>

        <p v-if="loading" role="status" class="text-body-medium text-on-surface-variant">
          Loading your date…
        </p>
        <div v-else-if="loadFailure" class="flex flex-col items-start gap-2">
          <p role="alert" class="text-body-medium text-error">{{ loadFailure }}</p>
          <OraButton variant="text" @click="load">Retry</OraButton>
        </div>
        <p
          v-else-if="stored?.state === 'unreadable'"
          role="alert"
          class="text-body-medium text-error"
        >
          Your saved date couldn't be read. Pick it again and save.
        </p>

        <IncomeDayPicker v-model="shown" :disabled="!stored || busy" />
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
          <OraButton
            type="submit"
            size="m"
            :form="formId"
            :disabled="busy || !stored"
            :aria-busy="busy"
          >
            {{ busy ? 'Saving…' : 'Save' }}
          </OraButton>
        </footer>
      </template>
    </OraSheet>
  </div>
</template>
