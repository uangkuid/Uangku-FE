<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch, watchEffect } from 'vue'
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import IconPasskey from '@/core/designsystem/icons/IconPasskey.vue'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraBusyStatus from '@/core/designsystem/busy-status/OraBusyStatus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import OraSnackbar from '@/core/designsystem/snackbar/OraSnackbar.vue'
import { passkeyUseCases } from '@/features/auth/di'
import type { Passkey } from '../../domain/model/Passkey'
import { isSavingPasskey } from '../composables/usePasskeyCreation'
import { usePasskeys } from '../composables/usePasskeys'
import { isRenamingPasskey } from '../composables/useRenamePasskey'
import { passkeyActivity } from '../passkeyCopy'
import AddPasskeySheet from './AddPasskeySheet.vue'
import EditPasskeySheet from './EditPasskeySheet.vue'

const REMOVED_NOTICE_MS = 5000

const emit = defineEmits<{
  close: []
  /** How many sheets are stacked over this one, for the sheet below to step back far enough. */
  stacked: [count: number]
}>()

const supported = passkeyUseCases.isSupported()
const { passkeys, max, status, readAt, isFull, load, put, drop } = usePasskeys()
onMounted(load)

const adding = useOverlay(() => isSavingPasskey() || isRenamingPasskey())
const editing = useOverlay<Passkey>(isRenamingPasskey)
/** Sheets stacked over the one that edits a passkey. */
const aboveEdit = ref(0)
const stacked = computed(() => {
  if (editing.isOpen) return 1 + aboveEdit.value
  return adding.isOpen ? 1 : 0
})
watchEffect(() => emit('stacked', stacked.value))

const canAdd = computed(() => supported && status.value === 'ready' && !isFull.value)
const note = computed(() => {
  if (status.value !== 'ready') return ''
  if (!supported) {
    return passkeys.value.length
      ? "This browser can't create passkeys. You can still remove the ones you have."
      : "This browser can't create passkeys."
  }
  if (!isFull.value) return ''
  return `You have ${max.value} passkeys, the most you can have. Remove one to add another.`
})

const removed = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
onUnmounted(() => clearTimeout(timer))

// Also after closing without a change: a request that got no answer may have done something.
watch(
  () => adding.isOpen || editing.isOpen,
  (open) => {
    if (!open) void load()
  },
)
function onRenamed(passkey: Passkey) {
  put(passkey)
  editing.close()
}
function onRemoved(passkey: Passkey) {
  drop(passkey.id)
  editing.close()
  removed.value = true
  clearTimeout(timer)
  timer = setTimeout(() => (removed.value = false), REMOVED_NOTICE_MS)
}
</script>

<!-- `Popup — Passkeys`: the account's passkeys, stacked over My Account. -->
<template>
  <OraModalSheet
    title="Passkeys"
    overline="My Account"
    :covered="stacked > 0"
    :receded="stacked"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-3 px-7 pt-2 pb-6">
      <p class="text-body-medium text-on-surface-variant">
        Sign in with your fingerprint, face or screen lock. A passkey also opens your data.
      </p>
      <OraBanner v-if="note" tone="neutral">
        <template #icon><IconKey /></template>
        {{ note }}
      </OraBanner>

      <template v-if="status === 'ready' && passkeys.length">
        <h3 class="text-title-medium font-semibold">Your passkeys</h3>
        <OraList aria-label="Your passkeys">
          <OraListItem v-for="passkey in passkeys" :key="passkey.id">
            <template #leading>
              <IconPasskey class="size-6 text-on-surface-variant" />
            </template>
            <template #headline>
              <span class="wrap-anywhere">{{ passkey.name }}</span>
            </template>
            <template #supporting>{{ passkeyActivity(passkey, readAt) }}</template>
            <template #trailing>
              <OraButton
                variant="text"
                size="xs"
                aria-haspopup="dialog"
                :aria-label="`Edit ${passkey.name}`"
                @click="editing.open(passkey)"
              >
                Edit
              </OraButton>
            </template>
          </OraListItem>
        </OraList>
      </template>
      <OraBusyStatus v-else-if="status === 'loading'">Loading your passkeys…</OraBusyStatus>
      <div
        v-else
        class="flex flex-col items-center gap-4 rounded-corner-xl bg-surface-container-lowest px-6 py-8 text-center"
      >
        <span
          aria-hidden="true"
          class="flex size-14 items-center justify-center rounded-full bg-secondary-container text-on-secondary-container"
        >
          <IconPasskey class="size-6" />
        </span>
        <div class="flex flex-col gap-1" :role="status === 'error' ? 'alert' : undefined">
          <h3 class="text-title-medium font-semibold">
            {{ status === 'error' ? "Couldn't load your passkeys" : 'No passkeys yet' }}
          </h3>
          <p class="text-body-medium text-on-surface-variant">
            {{
              status === 'error'
                ? 'Check your connection and try again.'
                : 'Add one to sign in without typing your password and Secret Key.'
            }}
          </p>
        </div>
        <OraButton v-if="status === 'error'" size="s" @click="load">Try again</OraButton>
      </div>
    </div>

    <template #footer>
      <footer class="flex bg-surface-container px-6 pt-4 pb-6 *:flex-1">
        <OraButton size="m" aria-haspopup="dialog" :disabled="!canAdd" @click="adding.open()">
          <IconPlus class="size-5!" />
          Add passkey
        </OraButton>
      </footer>
    </template>

    <OraOverlay>
      <AddPasskeySheet v-if="adding.isOpen" @added="put" @close="adding.close()" />
    </OraOverlay>
    <OraOverlay>
      <EditPasskeySheet
        v-if="editing.isOpen && editing.payload"
        :passkey="editing.payload"
        :read-at="readAt"
        :last="passkeys.length === 1"
        @close="editing.close()"
        @renamed="onRenamed"
        @removed="onRemoved"
        @stacked="aboveEdit = $event"
      />
    </OraOverlay>
    <!-- Outside the sheet, which is transformed: nothing in it can be placed on the window. -->
    <Teleport to="body">
      <OraSnackbar
        v-if="removed"
        class="fixed bottom-6 left-6 z-50 w-108 max-w-[calc(100%-48px)] max-sm:bottom-28"
      >
        <template #icon><IconCheck /></template>
        Passkey removed.
      </OraSnackbar>
    </Teleport>
  </OraModalSheet>
</template>
