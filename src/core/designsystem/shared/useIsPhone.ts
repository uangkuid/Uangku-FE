import { onScopeDispose, ref } from 'vue'

/** The widths Tailwind's `max-sm:` covers, so that a script and its classes agree. */
const PHONE = '(width < 40rem)'

/**
 * Whether the window is as narrow as a phone's. Use it where the phone layout has other elements,
 * and `max-sm:` classes where it only styles them differently.
 */
export function useIsPhone() {
  // Absent in jsdom, which therefore gets the wide layout.
  const query = window.matchMedia?.(PHONE)
  const isPhone = ref(query?.matches ?? false)

  const update = (event: MediaQueryListEvent) => (isPhone.value = event.matches)
  query?.addEventListener('change', update)
  onScopeDispose(() => query?.removeEventListener('change', update))

  return isPhone
}
