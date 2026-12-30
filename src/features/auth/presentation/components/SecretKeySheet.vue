<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import IconDownload from '@/core/designsystem/icons/IconDownload.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { downloadFile } from '@/core/platform/files'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '@/features/auth/di'
import { EMERGENCY_KIT_FILE, loadEmergencyKitWriter } from '../emergencyKitPdf'
import SecretKeyField from './SecretKeyField.vue'

const emit = defineEmits<{ close: [] }>()

const router = useRouter()
const session = useSessionStore()
// Read once: the sheet does not outlive the session that holds it.
const secretKey = authUseCases.secretKey()
const busy = ref(false)
const failed = ref(false)
let closed = false
onUnmounted(() => (closed = true))

// Loaded ahead, so that the download does not wait for the library after the click.
onMounted(() => {
  // Downloading tries again and reports the failure.
  if (secretKey) loadEmergencyKitWriter().catch(() => {})
})

async function download() {
  const user = session.user
  if (!user || !secretKey || busy.value) return
  busy.value = true
  failed.value = false
  try {
    const write = await loadEmergencyKitWriter()
    // Closed, or signed out (perhaps from another tab) while the library loaded: leave no file behind.
    if (closed || authUseCases.secretKey() !== secretKey) return
    const signIn = router.resolve({ name: 'login' }).href
    downloadFile(
      write({
        name: user.name,
        email: user.email,
        secretKey,
        signInUrl: new URL(signIn, window.location.origin).href,
        createdOn: new Date(),
      }),
      EMERGENCY_KIT_FILE,
    )
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
</script>

<!--
  The account's Secret Key, to read, copy, or put into a new Emergency Kit. The key is the one this
  tab was unlocked with: it is in memory only, whether or not the device remembers it.
-->
<template>
  <OraModalSheet title="Secret Key" overline="My Account" @close="emit('close')">
    <div class="flex flex-col gap-5 px-7 pt-2 pb-6">
      <p v-if="secretKey" class="text-body-large text-on-surface-variant">
        You need your Secret Key, email and password to sign in on a new device. Orata does not
        store it, so keep a copy somewhere safe.
      </p>
      <SecretKeyField v-if="secretKey" key-name="Secret Key" :secret-key="secretKey" />
      <template v-else>
        <p class="text-body-large text-on-surface-variant">
          You signed in with a passkey, so we can't show your Secret Key here. You'll find it in
          your Emergency Kit.
        </p>
        <OraBanner tone="neutral">
          <template #icon><IconKey /></template>
          To see it here, sign out, then sign in with your password and Secret Key.
        </OraBanner>
      </template>
      <OraBanner v-if="failed" tone="error" role="alert">
        Couldn't make your Emergency Kit. Try again, and copy your Secret Key somewhere safe.
      </OraBanner>
    </div>

    <template #footer>
      <footer class="bg-surface-container px-6 pt-4 pb-6">
        <OraButton
          size="m"
          class="w-full"
          :disabled="!secretKey || busy"
          :aria-busy="busy"
          @click="download"
        >
          <IconDownload class="size-5!" />
          Download Emergency Kit
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
