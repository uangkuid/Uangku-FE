<script setup lang="ts">
import { useId, useTemplateRef } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import IconEye from '@/core/designsystem/icons/IconEye.vue'
import IconLock from '@/core/designsystem/icons/IconLock.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { POLICY_INTRO, POLICY_SECTIONS, POLICY_UPDATED } from '../privacyPolicy'

const emit = defineEmits<{ close: [] }>()

const id = useId()
const sections = useTemplateRef<HTMLElement[]>('sections')

// Scrolls by hand: a `#fragment` link would change the address, which an open overlay does not let
// the router do. Focus goes along, so that the keyboard and a screen reader continue from there.
function goTo(index: number) {
  // The order of a `v-for` ref is not guaranteed, so the section is found by its place.
  const section = sections.value?.find((element) => element.dataset.index === String(index))
  if (!section) return
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  section.focus({ preventScroll: true })
  // jsdom has no scrolling.
  section.scrollIntoView?.({ block: 'start', behavior: still ? 'auto' : 'smooth' })
}
</script>

<!--
  The Privacy Policy, stacked over My Account: the introduction, a table of contents and one card per
  section. The text is part of the app, so it also opens without a connection.
-->
<template>
  <OraModalSheet title="Privacy Policy" overline="My Account" @close="emit('close')">
    <div class="flex flex-col gap-6 px-7 pt-2 pb-7">
      <div class="flex flex-col gap-2">
        <p class="text-body-large text-on-surface-variant">{{ POLICY_INTRO }}</p>
        <p class="text-label-medium text-on-surface-variant">{{ POLICY_UPDATED }}</p>
      </div>

      <nav :aria-labelledby="`${id}-contents`" class="flex flex-col gap-3">
        <h3 :id="`${id}-contents`" class="text-title-small">Contents</h3>
        <ul class="flex flex-wrap gap-2">
          <li v-for="({ title }, index) in POLICY_SECTIONS" :key="title">
            <OraButton
              variant="tonal"
              class="bg-surface-container-highest! text-on-surface!"
              @click="goTo(index)"
            >
              {{ title }}
            </OraButton>
          </li>
        </ul>
      </nav>

      <div class="flex flex-col gap-0.75">
        <section
          v-for="({ title, blocks }, index) in POLICY_SECTIONS"
          :key="title"
          ref="sections"
          :data-index="index"
          tabindex="-1"
          :aria-labelledby="`${id}-${index}`"
          class="focus-ring flex scroll-mt-2 flex-col gap-3 rounded-list-inner bg-surface-container-lowest p-5 first:rounded-t-list-outer last:rounded-b-list-outer"
        >
          <h3 :id="`${id}-${index}`" class="text-title-medium font-semibold">{{ title }}</h3>
          <template v-for="(block, position) in blocks" :key="position">
            <p v-if="block.type === 'text'" class="text-body-medium text-on-surface-variant">
              {{ block.text }}
            </p>
            <ul
              v-else-if="block.type === 'list'"
              class="flex list-disc flex-col gap-2 pl-5 text-body-medium text-on-surface-variant"
            >
              <li v-for="item in block.items" :key="item">{{ item }}</li>
            </ul>
            <div v-else class="flex flex-col gap-2">
              <div
                class="flex flex-col gap-3 rounded-corner-lg bg-primary-container p-4 text-on-primary-container"
              >
                <h4 class="flex items-center gap-3 text-title-small font-semibold">
                  <IconLock class="size-6 flex-none" />
                  We can't read
                </h4>
                <ul class="flex list-disc flex-col gap-2 pl-5 text-body-medium">
                  <li v-for="item in block.hidden" :key="item">{{ item }}</li>
                </ul>
              </div>
              <div class="flex flex-col gap-3 rounded-corner-lg bg-surface-container p-4">
                <h4 class="flex items-center gap-3 text-title-small font-semibold">
                  <IconEye class="size-6 flex-none" />
                  We can see
                </h4>
                <ul class="flex list-disc flex-col gap-2 pl-5 text-body-medium">
                  <li v-for="item in block.visible" :key="item">{{ item }}</li>
                </ul>
              </div>
            </div>
          </template>
        </section>
      </div>
    </div>
  </OraModalSheet>
</template>
