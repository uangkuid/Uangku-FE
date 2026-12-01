<script setup lang="ts">
import AuthBrandPanel from './AuthBrandPanel.vue'
</script>

<!--
  The two columns of the screens before signing in: the brand panel and the form. The `art` slot
  replaces the panel's illustration, and `back` holds the way back, which a phone puts beside the
  logo.
-->
<template>
  <main
    class="relative grid min-h-dvh grid-cols-1 content-start gap-4 p-4 split:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] split:content-normal"
  >
    <AuthBrandPanel>
      <slot name="art" />
    </AuthBrandPanel>

    <section class="flex items-center justify-center py-6 max-sm:py-0 split:px-6">
      <div class="flex w-full max-w-110 flex-col gap-6 max-sm:gap-4">
        <div
          v-if="$slots.back"
          class="-mb-2 -ml-2 flex self-start max-sm:absolute max-sm:top-3.5 max-sm:left-2 max-sm:m-0"
        >
          <slot name="back" />
        </div>
        <slot />
      </div>
    </section>
  </main>
</template>
