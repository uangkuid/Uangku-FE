<script setup lang="ts">
import IconDownload from '@/core/designsystem/icons/IconDownload.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { authUseCases } from '@/features/auth/di'
import { useKitDownload } from '../composables/useKitDownload'
import SecretKeyField from './SecretKeyField.vue'

const emit = defineEmits<{ close: [] }>()

// Read once: the sheet does not outlive the session that holds it.
const secretKey = authUseCases.secretKey()
const { busy, failed, download } = useKitDownload(() => authUseCases.secretKey())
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
