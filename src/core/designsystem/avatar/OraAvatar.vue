<script setup lang="ts">
import { ref, watch } from 'vue'

type Size = 'xs' | 'sm' | 'md'

const { size = 'xs', src = null } = defineProps<{
  initials: string
  size?: Size
  /** The user's picture. The initials show until it loads, and again when it fails (an expired URL). */
  src?: string | null
}>()

const sizeClasses: Record<Size, string> = {
  xs: 'h-7 w-7.5 text-[12px]',
  sm: 'size-10 text-[14px]',
  md: 'size-14 text-[18px]',
}

const failed = ref(false)
// A new picture gets its own chance to load.
watch(
  () => src,
  () => (failed.value = false),
)
</script>

<!-- The design system's avatar. Its colors do not follow the theme; override them with `!`. -->
<template>
  <span
    class="relative flex flex-none items-center justify-center overflow-hidden rounded-full bg-logo-blue leading-4.5 font-bold text-on-logo-blue"
    :class="sizeClasses[size]"
    aria-hidden="true"
  >
    {{ initials }}
    <img
      v-if="src && !failed"
      :src="src"
      alt=""
      class="absolute inset-0 size-full object-cover"
      @error="failed = true"
    />
  </span>
</template>
