<script setup lang="ts">
import { onMounted, onUnmounted, useId, useTemplateRef, watch } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import IconClose from '@/core/designsystem/icons/IconClose.vue'
import OraSheet from '@/core/designsystem/sheet/OraSheet.vue'
import StepProgress from './StepProgress.vue'

const props = defineProps<{
  title: string
  step: number
  total: number
  /** The primary button's label. */
  action: string
  /** A request is on its way, so there is no going back. */
  busy: boolean
  /** The sheet cannot be left until the server answers. */
  held: boolean
  canContinue: boolean
}>()

const emit = defineEmits<{ close: []; back: []; submit: [] }>()

const titleId = useId()
const formId = useId()
const root = useTemplateRef('root')

function close() {
  if (!props.held) emit('close')
}

// Each step's field takes the focus, and it returns to the switch that opened the sheet on close.
const opener = document.activeElement as HTMLElement | null
// The first one in reading order: a read-only key is a textarea.
const focusField = () =>
  root.value?.querySelector<HTMLElement>('textarea, input')?.focus({ preventScroll: true })
onMounted(focusField)
watch(() => props.step, focusField, { flush: 'post' })
onUnmounted(() => {
  if (opener?.isConnected) opener.focus({ preventScroll: true })
})
</script>

<!--
  A sheet of a few steps over My Account, for setting the PIN, turning it off and changing the
  password or Secret Key. The slot holds the current step's fields. On a phone it is as tall as My Account's other
  sub sheets.
-->
<template>
  <div ref="root" class="fixed inset-0 z-50 overflow-clip" @keydown.esc.stop="close">
    <div
      aria-hidden="true"
      data-testid="scrim"
      class="absolute inset-0 bg-scrim opacity-8 [transition:opacity_var(--motion-slow-effects)] max-sm:opacity-32 starting:opacity-0 sheet-leaving:opacity-0"
      @click="close"
    ></div>

    <OraSheet
      :title-id="titleId"
      :title="title"
      overline="My Account"
      tabindex="-1"
      class="w-[min(480px,calc(100%-32px))] outline-none [transition:translate_var(--motion-default-spatial),transform_var(--motion-default-spatial)] max-sm:starting:translate-y-full max-sm:sheet-leaving:translate-y-full sm:starting:translate-x-[calc(100%+32px)] sm:sheet-leaving:translate-x-[calc(100%+32px)]"
      @dismiss="close"
    >
      <template #action>
        <OraIconButton
          label="Close"
          class="bg-surface-container-high text-on-surface!"
          :disabled="held"
          @click="close"
        >
          <IconClose />
        </OraIconButton>
      </template>

      <form
        :id="formId"
        class="flex flex-col gap-4 px-7 pt-2 pb-6"
        @submit.prevent="emit('submit')"
      >
        <StepProgress :current="step" :total="total" />
        <slot />
      </form>

      <template #footer>
        <footer class="flex gap-3 px-6 pt-4 pb-6 *:flex-1">
          <OraButton
            variant="outlined"
            size="m"
            class="border-outline!"
            :disabled="busy"
            @click="step === 1 ? close() : emit('back')"
          >
            {{ step === 1 ? 'Cancel' : 'Back' }}
          </OraButton>
          <OraButton
            type="submit"
            size="m"
            :form="formId"
            :disabled="!canContinue"
            :aria-busy="busy"
          >
            {{ action }}
          </OraButton>
        </footer>
      </template>
    </OraSheet>
  </div>
</template>
