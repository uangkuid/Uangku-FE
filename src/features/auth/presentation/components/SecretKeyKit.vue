<script setup lang="ts">
import { computed, ref, useId, type Component } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import IconArrowRight from '@/core/designsystem/icons/IconArrowRight.vue'
import IconCopy from '@/core/designsystem/icons/IconCopy.vue'
import IconDownload from '@/core/designsystem/icons/IconDownload.vue'
import IconEye from '@/core/designsystem/icons/IconEye.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import IconLock from '@/core/designsystem/icons/IconLock.vue'
import IconPrint from '@/core/designsystem/icons/IconPrint.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCheckbox from '@/core/designsystem/checkbox/OraCheckbox.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'

const props = defineProps<{
  title: string
  intro: string
  steps: string[]
  /** The read-only field that says whose key this is. */
  owner: { label: string; value: string; icon: Component }
  /** What the key is called, e.g. "Family Secret Key". */
  keyName: string
  secretKey: string
  /** What the kit is called, e.g. "Emergency Kit". */
  kitName: string
  /** The file that saving produces. */
  fileName: string
  /** Said after the file name once the key is saved. */
  savedNote: string
  /** Said while the key is not saved yet. */
  hint: string
  next: { label: string; to: RouteLocationRaw }
  /** Writes the kit to a file. Without it (the prototype screens) only the confirmation shows. */
  save?: () => Promise<void>
  /** Prints the kit, likewise. */
  print?: () => Promise<void>
  /**
   * What the user states once the kit was handed over, e.g. "I stored my Family Secret Key". A browser
   * cannot tell whether a download was kept or a print went through, so with this the way on opens
   * only after the box is ticked (`confirmed`).
   */
  confirm?: string
}>()

const confirmed = defineModel<boolean>('confirmed', { default: false })

const id = useId()
const shown = ref(false)
const copied = ref(false)
/** How the kit was last handed over; null until it has been. */
const handed = ref<'saved' | 'printed' | null>(null)
const failed = ref(false)

async function handOver(how: 'saved' | 'printed') {
  failed.value = false
  try {
    await (how === 'saved' ? props.save : props.print)?.()
    // The prototype screens have no printout of their own to announce.
    handed.value = how === 'printed' && props.print ? 'printed' : 'saved'
  } catch {
    failed.value = true
  }
}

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

<!-- The step that hands a secret key over: what it is, the key itself and saving a copy of it. -->
<template>
  <div class="flex flex-col gap-4">
    <h1 class="text-headline-medium font-semibold max-sm:text-headline-small max-sm:font-semibold">
      {{ title }}
    </h1>
    <p class="text-body-large text-on-surface-variant">{{ intro }}</p>
    <ol class="flex flex-col gap-3">
      <li v-for="(step, index) in steps" :key="step" class="flex items-center gap-3.5">
        <span
          aria-hidden="true"
          class="flex size-8 flex-none items-center justify-center rounded-full bg-secondary-container text-label-large font-semibold text-on-secondary-container"
        >
          {{ index + 1 }}
        </span>
        <span class="text-body-large">{{ step }}</span>
      </li>
    </ol>

    <OraTextField
      :id="`${id}-owner`"
      :label="owner.label"
      :model-value="owner.value"
      type="text"
      readonly
    >
      <template #icon><component :is="owner.icon" /></template>
    </OraTextField>

    <div class="flex flex-col gap-2">
      <OraTextField
        :id="`${id}-key`"
        :label="`Your ${keyName}`"
        :model-value="shown ? secretKey : masked"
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
        {{
          copied ? 'Copied. Paste it into your password manager, then clear your clipboard.' : ''
        }}
      </span>
    </div>

    <div class="flex gap-2">
      <OraButton size="m" class="flex-1!" @click="handOver('saved')">
        <IconDownload class="size-5!" />
        Save Secret Key
      </OraButton>
      <OraIconButton
        :label="`Print ${kitName}`"
        :title="`Print ${kitName}`"
        variant="outlined"
        size="m"
        class="border-outline! text-primary!"
        @click="handOver('printed')"
      >
        <IconPrint />
      </OraIconButton>
    </div>

    <slot name="options" />

    <OraBanner v-if="failed" tone="error" role="alert">
      Couldn't make your {{ kitName }}. Try again, and copy your {{ keyName }} somewhere safe.
    </OraBanner>

    <OraBanner v-if="handed" tone="success" role="status">
      <strong class="font-semibold">
        {{ handed === 'saved' ? `Saved as ${fileName}.` : `Opened ${fileName} for printing.` }}
      </strong>
      {{ savedNote }}
    </OraBanner>
    <!-- With `confirm` the user's word opens the way, however they kept the key (file, print or copy). -->
    <template v-if="handed || confirm">
      <label v-if="confirm" class="-ml-2.5 flex items-center gap-1 text-body-medium">
        <OraCheckbox v-model="confirmed" />
        {{ confirm }}
      </label>
      <OraButton
        v-if="!confirm || confirmed"
        :as="RouterLink"
        :to="next.to"
        variant="tonal"
        size="m"
      >
        {{ next.label }}
        <IconArrowRight class="size-5!" />
      </OraButton>
      <OraButton v-else disabled variant="tonal" size="m">
        {{ next.label }}
        <IconArrowRight class="size-5!" />
      </OraButton>
    </template>
    <p v-if="!handed" class="flex items-start gap-2 text-body-small text-on-surface-variant">
      <IconLock class="mt-px size-4 flex-none" stroke-width="2.2" />
      {{ hint }}
    </p>
  </div>
</template>
