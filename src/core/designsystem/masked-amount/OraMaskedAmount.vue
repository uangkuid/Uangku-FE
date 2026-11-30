<script setup lang="ts">
import { ref, watch } from 'vue'
import OraRollingNumber from '@/core/designsystem/rolling-number/OraRollingNumber.vue'

const props = defineProps<{
  /** The formatted amount, e.g. `Rp 10.000.000`. */
  value: string
  /** What stands in for it while it is masked, e.g. `Rp ••••••`. */
  mask: string
  masked: boolean
}>()

/** The roll from one state to the other; `id` restarts it when the state flips again. */
const roll = ref<{ id: number; from: string; to: string }>()
let rolls = 0

watch(
  () => props.masked,
  (masked) => {
    const [from, to] = masked ? [props.value, props.mask] : [props.mask, props.value]
    roll.value = { id: ++rolls, from, to }
  },
)
</script>

<!--
  An amount that can be hidden from onlookers. It turns to its mask, and back, like slot machine
  reels. Give it the type styles; digits line up best with `tabular-nums`. While the reels turn, the
  text stays for screen readers only.
-->
<template>
  <span class="relative [font-kerning:none]">
    <span :class="roll && 'motion-safe:sr-only'">{{ masked ? mask : value }}</span>
    <OraRollingNumber
      v-if="roll"
      :key="roll.id"
      morph
      :from="roll.from"
      :to="roll.to"
      @done="roll = undefined"
    />
  </span>
</template>
