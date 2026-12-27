import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'

/**
 * The offer to unlock with the PIN next time, over the screen that a sign-in with the password opens.
 * App.vue renders it.
 */
export const usePinUnlockOfferStore = defineStore('pinUnlockOffer', () => {
  /** The device is being enrolled: the answer has to be seen, so Back leaves the sheet open. */
  const saving = ref(false)
  const overlay = useOverlay(() => saving.value)
  const isOpen = computed(() => overlay.isOpen)

  return { isOpen, saving, open: () => overlay.open(), close: () => overlay.close() }
})
