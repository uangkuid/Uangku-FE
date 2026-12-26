import { onScopeDispose, ref } from 'vue'

/** Follows a media query. `fallback` is the answer where there is none, as in jsdom. */
export function useMediaQuery(condition: string, fallback = false) {
  const query = window.matchMedia?.(condition)
  const matches = ref(query?.matches ?? fallback)

  const update = (event: MediaQueryListEvent) => (matches.value = event.matches)
  query?.addEventListener('change', update)
  onScopeDispose(() => query?.removeEventListener('change', update))

  return matches
}
