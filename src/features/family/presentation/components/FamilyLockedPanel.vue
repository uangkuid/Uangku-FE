<script setup lang="ts">
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import IconLock from '@/core/designsystem/icons/IconLock.vue'
import IconTransactions from '@/core/designsystem/icons/IconTransactions.vue'
import IconFamily from '@/core/designsystem/icons/IconFamily.vue'
import IconWallet from '@/core/designsystem/icons/IconWallet.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import ShapeBlob from '@/core/designsystem/shapes/ShapeBlob.vue'

defineEmits<{ enter: [] }>()

// What the key opens, named but never shown: a gate leaks no family data, not even the name.
const LOCKED = [
  { icon: IconWallet, title: 'Shared wallets', text: 'Names and balances' },
  { icon: IconTransactions, title: 'Family transactions', text: 'History and weekly summary' },
  { icon: IconFamily, title: 'Members', text: 'Invites and wallet access' },
]
</script>

<!-- `Family — locked`: the Family screen while the Family Key has not been entered. -->
<template>
  <section aria-labelledby="locked-title" class="flex flex-col gap-3">
    <div
      class="flex flex-col items-center gap-3 rounded-corner-xxl bg-surface-container-low px-6 py-12 text-center max-sm:px-4 max-sm:py-8"
    >
      <div
        aria-hidden="true"
        class="relative mb-2 flex h-50 w-full max-w-105 items-center justify-center overflow-hidden rounded-corner-xl bg-surface-container-high"
      >
        <ShapeBlob class="absolute -top-10 -right-10 size-56 text-surface-container-highest" />
        <span
          class="relative flex h-20 w-33 flex-col items-start justify-between rounded-corner-lg bg-surface p-3.5 text-on-surface-variant shadow-elevation-2"
        >
          <IconFamily class="size-5" />
          <span class="h-1.5 w-16 rounded-full bg-surface-container-high"></span>
        </span>
        <span
          class="absolute top-[38px] left-[58%] flex size-14 items-center justify-center rounded-corner-lg bg-inverse-surface text-inverse-on-surface shadow-elevation-2"
        >
          <IconLock class="size-6" />
        </span>
      </div>
      <h2 id="locked-title" class="font-display text-headline-small font-semibold">
        Your family is locked
      </h2>
      <p class="max-w-[52ch] text-body-large text-on-surface-variant">
        Signing in doesn't unlock your family. For now, enter any placeholder text as the key to see
        what you share.
      </p>
      <OraButton class="max-sm:w-full" @click="$emit('enter')">
        <IconKey />
        Enter Family Key
      </OraButton>
      <!-- Until there are family keys nothing checks the key, so the panel doesn't send anyone to
        fetch a real one. -->
      <p class="text-body-small text-on-surface-variant" data-testid="prototype-notice">
        Prototype: any key opens the family for now. Don't enter your real Family Secret Key.
      </p>
    </div>

    <ul class="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-3">
      <li
        v-for="item in LOCKED"
        :key="item.title"
        class="flex items-center gap-3 rounded-corner-xl bg-surface-container-low px-4 py-3"
      >
        <span
          class="flex size-10 flex-none items-center justify-center rounded-full bg-primary-container text-on-primary-container [&>svg]:size-5"
          aria-hidden="true"
        >
          <component :is="item.icon" />
        </span>
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="text-title-small font-semibold">{{ item.title }}</span>
          <span class="text-body-small text-on-surface-variant">{{ item.text }}</span>
        </span>
        <IconLock class="size-4 flex-none text-on-surface-variant" aria-label="Locked" />
      </li>
    </ul>
  </section>
</template>
