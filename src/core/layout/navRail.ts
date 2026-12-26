import { ref } from 'vue'
import { defineStore } from 'pinia'

/** Whether the navigation rail is expanded. Each screen draws its own rail, so it is kept here. */
export const useNavRailStore = defineStore('navRail', () => {
  const expanded = ref(false)

  /** Whether the panel with the section's screens is open beside it (`navPanels`). */
  const panelOpen = ref(true)

  return { expanded, panelOpen }
})
