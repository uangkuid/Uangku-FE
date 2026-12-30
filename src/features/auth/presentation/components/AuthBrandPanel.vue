<script setup lang="ts">
import logoUrl from '@/assets/orata-logo.svg'
import IconLock from '@/core/designsystem/icons/IconLock.vue'
import IconShieldCheck from '@/core/designsystem/icons/IconShieldCheck.vue'
import LockedAccountArt from './LockedAccountArt.vue'
import ShapeClover from './ShapeClover.vue'
import ShapeCookie from './ShapeCookie.vue'
</script>

<!--
  Below `split` this is a compact banner above the form (not covered by the design); on a phone, the
  logo above the illustration. The default slot replaces the illustration.
-->
<template>
  <section
    class="relative flex flex-col justify-between gap-8 overflow-hidden rounded-card bg-primary-container p-6 text-on-primary-container max-sm:gap-4 max-sm:overflow-visible max-sm:rounded-none max-sm:bg-transparent max-sm:p-0 split:rounded-corner-xxl split:p-12"
    aria-label="About Orata"
  >
    <ShapeCookie
      class="absolute -right-22.5 -bottom-25 size-65 text-tertiary-container opacity-55 max-sm:hidden split:-right-42.5 split:-bottom-37.5 split:size-140"
    />
    <ShapeClover
      class="absolute top-52.5 -left-25 hidden size-75 text-secondary-container opacity-70 split:block"
    />
    <img
      :src="logoUrl"
      alt="Orata"
      width="104"
      height="40"
      class="relative h-10 w-26 self-start max-sm:self-center"
    />

    <!-- Decorative -->
    <div
      class="relative hidden self-center max-sm:flex max-sm:justify-center max-sm:self-stretch max-sm:overflow-hidden max-sm:rounded-card max-sm:bg-primary-container max-sm:py-7 split:block"
      aria-hidden="true"
    >
      <div class="max-sm:[zoom:0.82]">
        <slot><LockedAccountArt /></slot>
      </div>
    </div>

    <div class="relative flex max-w-130 flex-col gap-4 max-sm:hidden">
      <p class="font-display text-headline-medium font-semibold split:text-display-medium">
        Your money,<br />your eyes only.
      </p>
      <p class="text-body-large">
        Encrypted on your device. Only your Secret Key or a passkey you add can open it.
      </p>
      <ul class="mt-2 flex flex-wrap gap-x-6 gap-y-2">
        <li class="inline-flex items-center gap-2 text-label-large">
          <IconLock width="20" height="20" />End-to-end encrypted
        </li>
        <li class="inline-flex items-center gap-2 text-label-large">
          <IconShieldCheck width="20" height="20" />Open source
        </li>
      </ul>
    </div>
  </section>
</template>
