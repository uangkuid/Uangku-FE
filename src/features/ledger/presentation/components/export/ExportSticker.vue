<script setup lang="ts">
import { computed } from 'vue'
import ShapeBlob from '@/core/designsystem/shapes/ShapeBlob.vue'
import ShapeBurst from '@/core/designsystem/shapes/ShapeBurst.vue'
import ShapeScallop from '@/core/designsystem/shapes/ShapeScallop.vue'

type Tone = 'primary' | 'secondary' | 'tertiary' | 'gold'

const { shape, tone } = defineProps<{
  shape: 'blob' | 'burst' | 'scallop' | 'square'
  tone: Tone
}>()

const shapes = { blob: ShapeBlob, burst: ShapeBurst, scallop: ShapeScallop }
const drawing = computed(() => (shape === 'square' ? null : shapes[shape]))
const colors: Record<Tone, { shape: string; square: string; icon: string }> = {
  primary: {
    shape: 'text-primary-container',
    square: 'bg-primary-container',
    icon: 'text-on-primary-container',
  },
  secondary: {
    shape: 'text-secondary-container',
    square: 'bg-secondary-container',
    icon: 'text-on-secondary-container',
  },
  tertiary: {
    shape: 'text-tertiary-container',
    square: 'bg-tertiary-container',
    icon: 'text-on-tertiary-container',
  },
  gold: { shape: 'text-brand-gold', square: 'bg-brand-gold', icon: '' },
}
</script>

<!--
  A sticker of the design system: a shape with a thin outline, and an icon in the slot (none on gold).
  The `class` of the caller places, sizes and tilts it.
-->
<template>
  <span aria-hidden="true" class="absolute flex items-center justify-center">
    <component
      :is="drawing"
      v-if="drawing"
      class="absolute inset-0 size-full overflow-visible stroke-on-surface stroke-1 [&_path]:[vector-effect:non-scaling-stroke]"
      :class="colors[tone].shape"
    />
    <span
      v-else
      class="absolute inset-0 rounded-[28%] border border-on-surface"
      :class="colors[tone].square"
    ></span>
    <span class="relative size-[46%] [&>svg]:size-full" :class="colors[tone].icon"><slot /></span>
  </span>
</template>
