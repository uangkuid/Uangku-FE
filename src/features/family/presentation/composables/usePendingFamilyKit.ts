import { watch } from 'vue'
import { useRouter } from 'vue-router'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { useUnloadWarning } from '@/features/auth/presentation/composables/useUnloadWarning'
import { useFamilyStore } from '../stores/family'

/**
 * A new Family Secret Key (after a rotation or a replacement) exists only in memory until its Family
 * Kit is stored. It is called once, by the app: the request that makes the key may still be running
 * when the user is on another screen, so the kit opens from wherever they are, as soon as no sheet
 * is in the way, and a reload asks first until then.
 */
export function usePendingFamilyKit() {
  const family = useFamilyStore()
  const overlays = useOverlayStore()
  const router = useRouter()

  watch(
    // The route too: a navigation that overtook the kit's is followed by another try.
    [() => family.secretWaiting && !overlays.isOpen, () => router.currentRoute.value.fullPath],
    async ([show]) => {
      if (!show) return
      const failed = await router.push({ name: 'family-kit' })
      if (!failed) family.secretWaiting = false
    },
    { immediate: true },
  )

  useUnloadWarning(() => family.rotating || family.replacingSecret || family.secretWaiting)
}
