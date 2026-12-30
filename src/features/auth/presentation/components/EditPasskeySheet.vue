<script setup lang="ts">
import { computed, toRef, useId, watchEffect } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraDialog from '@/core/designsystem/dialog/OraDialog.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import type { Passkey } from '../../domain/model/Passkey'
import { isRemovingPasskey } from '../composables/useRemovePasskey'
import { useRenamePasskey } from '../composables/useRenamePasskey'
import { passkeyActivity } from '../passkeyCopy'
import PasskeyNameField from './PasskeyNameField.vue'
import RemovePasskeySheet from './RemovePasskeySheet.vue'

const props = defineProps<{
  passkey: Passkey
  /** When the passkey was read, which its "2 hours ago" counts from. */
  readAt: number
  /** The account's only one. */
  last: boolean
}>()

const emit = defineEmits<{
  close: []
  renamed: [passkey: Passkey]
  removed: [passkey: Passkey]
  stacked: [count: number]
}>()

const { name, nameError, saving, failure, save } = useRenamePasskey(
  toRef(props, 'passkey'),
  (passkey) => emit('renamed', passkey),
)
const formId = useId()

function close() {
  if (!saving.value) emit('close')
}
async function submit() {
  if (await save()) emit('close')
}

const asking = useOverlay()
const removing = useOverlay(isRemovingPasskey)
watchEffect(() => emit('stacked', removing.isOpen ? 1 : 0))
const title = computed(() =>
  props.last ? 'Remove your only passkey?' : `Remove ${props.passkey.name}?`,
)
function goOn() {
  removing.open()
  asking.close()
}
</script>

<!-- `Popup — Edit passkey`, stacked over the passkeys. Removing one starts with a dialog. -->
<template>
  <OraModalSheet
    title="Edit passkey"
    overline="My Account · Passkeys"
    :covered="asking.isOpen || removing.isOpen"
    :receded="removing.isOpen"
    @close="close"
  >
    <span
      aria-hidden="true"
      class="absolute top-1/2 left-2 -mt-5 h-10 w-1 rounded-full bg-outline-variant max-sm:hidden"
    ></span>

    <form
      :id="formId"
      class="flex flex-col gap-4 px-7 pt-2 pb-6"
      novalidate
      @submit.prevent="submit"
    >
      <PasskeyNameField v-model="name" :error="nameError" :readonly="saving" />
      <p class="text-body-medium text-on-surface-variant">{{ passkeyActivity(passkey, readAt) }}</p>
      <OraButton
        variant="text"
        class="self-center text-error!"
        aria-haspopup="dialog"
        :disabled="saving"
        @click="asking.open()"
      >
        Remove passkey
      </OraButton>
      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>
    </form>

    <template #footer>
      <footer class="flex gap-3 bg-surface-container px-6 pt-4 pb-6 *:flex-1">
        <OraButton
          variant="outlined"
          size="m"
          class="border-outline!"
          :disabled="saving"
          @click="close"
        >
          Cancel
        </OraButton>
        <OraButton
          type="submit"
          size="m"
          :form="formId"
          :disabled="saving || !!nameError"
          :aria-busy="saving"
        >
          {{ saving ? 'Saving…' : 'Save' }}
        </OraButton>
      </footer>
    </template>

    <OraOverlay>
      <OraDialog v-if="asking.isOpen" :title="title" @close="asking.close()">
        <template v-if="last">
          After this, sign in with your email, password and Secret Key. Keep your Emergency Kit
          close. We'll email you a code to confirm.
        </template>
        <template v-else>
          You can't sign in with it after this. Devices already signed in stay signed in. Also
          delete it from your device. We'll email you a code to confirm.
        </template>
        <template #actions>
          <OraButton variant="outlined" @click="asking.close()">Cancel</OraButton>
          <OraButton class="bg-error! text-on-error!" @click="goOn">Continue</OraButton>
        </template>
      </OraDialog>
    </OraOverlay>
    <OraOverlay>
      <RemovePasskeySheet
        v-if="removing.isOpen"
        :passkey="passkey"
        @close="removing.close()"
        @removed="emit('removed', passkey)"
      />
    </OraOverlay>
  </OraModalSheet>
</template>
