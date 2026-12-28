<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
import IconLock from '@/core/designsystem/icons/IconLock.vue'
import WalletNameField from '@/features/wallet/presentation/components/WalletNameField.vue'
import WalletPreview from '@/features/wallet/presentation/components/WalletPreview.vue'
import { walletErrorCopy } from '@/features/wallet/presentation/walletErrorCopy'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import OraSnackbar from '@/core/designsystem/snackbar/OraSnackbar.vue'
import OraSwitch from '@/core/designsystem/switch/OraSwitch.vue'
import type { WalletEditor } from '@/features/wallet/presentation/walletAccount'

const props = defineProps<{
  /** A family wallet is not offered: the screen shows nothing of the family's. */
  personalOnly?: boolean
  /** Starts with the family switch on. */
  defaultFamily?: boolean
  /** The list the new wallet joins. */
  wallets: WalletEditor
}>()

const emit = defineEmits<{
  close: []
  /** The wallet just created is to be shown. */
  show: [walletId: string]
}>()

const formId = useId()
const familyLabelId = useId()
const familyHintId = useId()

const name = ref('')
const tried = ref(false)
const saving = ref(false)
/** Why the last save failed. */
const failure = ref('')
/** The wallet this sheet created, while its confirmation is up. */
const created = ref<{ id: string; message: string }>()

const wantsFamily = ref(props.defaultFamily ?? false)
/** Null when the user cannot make a family wallet: the switch is then not offered. */
const shareWith = computed(() => (props.personalOnly ? null : props.wallets.shareWith))
const family = computed(() => shareWith.value !== null && wantsFamily.value)

const error = computed(() =>
  tried.value ? props.wallets.nameError(name.value, undefined, family.value) : '',
)

// A further change starts another wallet.
watch([name, wantsFamily], () => {
  failure.value = ''
  if (!created.value) return
  created.value = undefined
  tried.value = false
})

async function save() {
  // The name of the wallet just created is taken by now: saving again does nothing.
  if (created.value || saving.value) return
  tried.value = true
  failure.value = ''
  if (props.wallets.nameError(name.value, undefined, family.value)) return
  saving.value = true
  try {
    const wallet = await props.wallets.create(name.value, family.value)
    // The name is the user's own again, not a duplicate of what was saved.
    tried.value = false
    created.value = { id: wallet.id, message: `Wallet “${wallet.name}” created` }
  } catch (cause) {
    failure.value = walletErrorCopy(cause, 'create the wallet')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <OraModalSheet title="New Wallet" overline="Wallet" @close="emit('close')">
    <form :id="formId" class="flex flex-col gap-6 px-7 pt-2 pb-6" novalidate @submit.prevent="save">
      <p class="text-body-large text-on-surface-variant">Create a wallet to track your money.</p>

      <WalletPreview :name="name.trim()" :balance="0" :family="family" />
      <!-- Locked while saving, so that what is created is what the field still says. -->
      <WalletNameField v-model="name" :error="error" :disabled="saving" />

      <!-- Family admins only; the server refuses anyone else. -->
      <div
        v-if="shareWith !== null"
        class="flex items-center gap-4 rounded-list-outer bg-surface-container-lowest py-3.5 pr-4 pl-5"
      >
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span :id="familyLabelId" class="text-title-small font-semibold">Family Wallet</span>
          <span :id="familyHintId" class="text-body-small text-on-surface-variant">
            For {{ shareWith }}. Only you can open it until you add members.
          </span>
        </span>
        <OraSwitch
          v-model="wantsFamily"
          :disabled="saving"
          :aria-labelledby="familyLabelId"
          :aria-describedby="familyHintId"
        />
      </div>

      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>

      <p class="flex items-center gap-2 text-body-small text-on-surface-variant">
        <IconLock class="size-4 flex-none" stroke-width="2.2" />
        Encrypted on this device before it syncs.
        <template v-if="family">Categories and dates are not encrypted.</template>
      </p>
    </form>

    <template #footer>
      <footer class="relative flex gap-3 bg-surface-container px-6 pt-4 pb-6">
        <OraSnackbar
          v-if="created"
          action="Open"
          class="absolute inset-x-6 bottom-full"
          @action="emit('show', created.id)"
        >
          <template #icon><IconCheck /></template>
          {{ created.message }}
        </OraSnackbar>
        <OraButton variant="outlined" size="m" class="flex-1!" @click="emit('close')">
          Cancel
        </OraButton>
        <OraButton
          type="submit"
          size="m"
          class="flex-[1.4]!"
          :form="formId"
          :disabled="saving"
          :aria-busy="saving"
        >
          <IconCheck />
          {{ saving ? 'Creating…' : 'Create wallet' }}
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
