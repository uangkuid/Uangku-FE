import { computed } from 'vue'
import { defineStore } from 'pinia'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'

/** Whether the My Account side sheet is open over the current screen. App.vue renders it. */
export const useAccountSheetStore = defineStore('accountSheet', () => {
  const overlay = useOverlay()
  const isOpen = computed(() => overlay.isOpen)

  return { isOpen, open: () => overlay.open(), close: () => overlay.close() }
})
