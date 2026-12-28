<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import IconCopy from '@/core/designsystem/icons/IconCopy.vue'
import IconEye from '@/core/designsystem/icons/IconEye.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'

const props = defineProps<{
  /** What the key is called, e.g. "Family Secret Key". */
  keyName: string
  secretKey: string
}>()

const id = useId()
const shown = ref(false)
const copied = ref(false)

/** The first group stays readable; the rest is dotted until the key is shown. */
const masked = computed(() =>
  props.secretKey
    .split('-')
    .map((group, index) => (index ? '•'.repeat(group.length) : group))
    .join('-'),
)

async function copy() {
  try {
    await navigator.clipboard.writeText(props.secretKey)
    copied.value = true
  } catch {
    // The clipboard is unavailable or refused; the key can still be shown and typed.
    copied.value = false
  }
}
</script>

<!-- A secret key, read only: masked until shown, copyable, and never cut off at one line. -->
<template>
  <div class="flex flex-col gap-2">
    <OraTextField
      :id="id"
      :label="`Your ${keyName}`"
      :model-value="shown ? secretKey : masked"
      multiline
      type="text"
      class="font-semibold tracking-[0.5px] tabular-nums"
      readonly
    >
      <template #icon><IconKey /></template>
      <template #trailing>
        <span class="flex">
          <OraIconButton
            :label="shown ? `Hide ${keyName}` : `Show ${keyName}`"
            :selected="shown"
            @click="shown = !shown"
          >
            <IconEye :off="shown" />
          </OraIconButton>
          <OraIconButton :label="`Copy ${keyName}`" @click="copy">
            <IconCopy />
          </OraIconButton>
        </span>
      </template>
    </OraTextField>
    <span role="status" class="min-h-4 text-body-small text-on-surface-variant">
      {{ copied ? 'Copied. Paste it into your password manager, then clear your clipboard.' : '' }}
    </span>
  </div>
</template>
