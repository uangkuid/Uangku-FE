<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
import IconLock from '@/core/designsystem/icons/IconLock.vue'
import IconMoon from '@/core/designsystem/icons/IconMoon.vue'
import IconSun from '@/core/designsystem/icons/IconSun.vue'
import IconTrash from '@/core/designsystem/icons/IconTrash.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraTag from '@/core/designsystem/tag/OraTag.vue'
import DeleteWalletDialog from '@/features/wallet/presentation/components/DeleteWalletDialog.vue'
import SleepWakeDialog from '@/features/wallet/presentation/components/SleepWakeDialog.vue'
import WalletNameField from '@/features/wallet/presentation/components/WalletNameField.vue'
import WalletPreview from '@/features/wallet/presentation/components/WalletPreview.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import OraSnackbar from '@/core/designsystem/snackbar/OraSnackbar.vue'
import OraSwitch from '@/core/designsystem/switch/OraSwitch.vue'
import type { WalletAccount } from '@/features/wallet/presentation/walletAccount'
import type { WalletEditor } from '@/features/wallet/presentation/walletAccount'
import { walletErrorCopy } from '@/features/wallet/presentation/walletErrorCopy'

const props = defineProps<{
  wallet: WalletAccount
  /** The list the wallet belongs to. */
  wallets: WalletEditor
}>()

const emit = defineEmits<{ close: [] }>()

const formId = useId()
const familyLabelId = useId()
const familyHintId = useId()

const name = ref(props.wallet.name)
const tried = ref(false)
const error = computed(() =>
  tried.value ? props.wallets.nameError(name.value, props.wallet.id) : '',
)

/** The confirmation on screen; `undo` puts the wallet back as it was. */
const notice = ref<{ message: string; undo?: () => void }>()
watch(name, () => (notice.value = undefined))

const dialog = useOverlay<'sleep' | 'wake' | 'delete'>()
/** A change is on its way to the backend. */
const saving = ref(false)
/** Why the last change failed. */
const failure = ref('')
watch(name, () => (failure.value = ''))

/** Runs one change; the sheet stays as it was when the backend refuses it. */
async function change(whatFailed: string, run: () => Promise<void>): Promise<boolean> {
  if (saving.value) return false
  saving.value = true
  failure.value = ''
  try {
    await run()
    return true
  } catch (cause) {
    failure.value = walletErrorCopy(cause, whatFailed)
    notice.value = undefined
    return false
  } finally {
    saving.value = false
  }
}

// Its transactions, or our staff's decision, may have changed since the list was read.
void props.wallets.refreshDeletion(props.wallet.id)

/** The sleeping wallet's buttons shrink to icons to make room for the trash, or once it is asked. */
const compact = computed(
  () => props.wallet.canRequestDelete || props.wallet.deleteRequested === true,
)

async function requestDeletion() {
  const { id } = props.wallet
  const done = await change('ask to delete the wallet', () => props.wallets.requestDeletion(id))
  dialog.close()
  if (done) notice.value = { message: 'Deletion requested.' }
}

async function confirm() {
  const sleeping = dialog.payload === 'sleep'
  const { id } = props.wallet
  // Waking takes a deletion request back, and putting it to sleep again would not restore that.
  const cancels = !sleeping && props.wallet.deleteRequested === true
  const done = await change(sleeping ? 'put the wallet to sleep' : 'wake the wallet up', () =>
    props.wallets.setSleeping(id, sleeping),
  )
  dialog.close()
  if (!done) return
  if (cancels) {
    notice.value = { message: 'Wallet is awake. The deletion request was cancelled.' }
    return
  }
  notice.value = {
    message: sleeping ? 'Wallet put to sleep.' : 'Wallet is awake and ready to use.',
    undo: () => void change('undo that', () => props.wallets.setSleeping(id, !sleeping)),
  }
}

function undo() {
  notice.value?.undo?.()
  notice.value = undefined
}

async function save() {
  if (!props.wallet.canManage) return
  tried.value = true
  if (props.wallets.nameError(name.value, props.wallet.id)) {
    notice.value = undefined
    return
  }
  const done = await change('save the changes', () =>
    props.wallets.rename(props.wallet.id, name.value),
  )
  if (done) notice.value = { message: 'Changes saved.' }
}
</script>

<template>
  <OraModalSheet
    title="Edit Wallet"
    overline="Wallet"
    :covered="dialog.isOpen"
    @close="emit('close')"
  >
    <form :id="formId" class="flex flex-col gap-6 px-7 pt-2 pb-6" novalidate @submit.prevent="save">
      <p class="text-body-large text-on-surface-variant">
        Update your wallet info to keep everything organized.
      </p>

      <WalletPreview
        :name="name.trim()"
        :balance="wallet.balance"
        :family="wallet.family"
        :sleeping="wallet.sleeping"
      />

      <div
        v-if="wallet.deleteRequested"
        role="status"
        class="flex flex-col items-start gap-2 rounded-corner-lg-inc bg-surface-container-highest px-4.5 py-3.5"
      >
        <OraTag color="primary">Requested</OraTag>
        <span class="text-body-medium">
          Our team will review the request to delete this wallet. Wake it up to cancel.
        </span>
      </div>

      <div
        v-else-if="wallet.sleeping"
        role="status"
        class="flex items-start gap-3 rounded-corner-lg-inc bg-surface-container-highest px-4.5 py-3.5"
      >
        <IconMoon class="mt-px size-5 flex-none text-on-surface-variant" />
        <span class="text-body-medium">
          <strong class="font-semibold">This wallet is asleep.</strong> It won’t show up when you
          add a transaction. Wake it up to use it again.
        </span>
      </div>

      <p v-if="!wallet.canManage" class="text-body-medium text-on-surface-variant">
        Only this wallet’s admin can change it.
      </p>

      <WalletNameField v-model="name" :error="error" :disabled="saving || !wallet.canManage" />

      <div
        class="flex items-center gap-4 rounded-list-outer bg-surface-container-lowest py-3.5 pr-4 pl-5"
      >
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span :id="familyLabelId" class="text-title-small font-semibold text-on-surface/38">
            Family Wallet
          </span>
          <span :id="familyHintId" class="text-body-small text-on-surface-variant">
            {{ wallet.family ? 'A family wallet.' : 'Only you can see this wallet.' }}
            This can’t be changed after the wallet is created.
          </span>
        </span>
        <OraSwitch
          :model-value="wallet.family"
          disabled
          :aria-labelledby="familyLabelId"
          :aria-describedby="familyHintId"
        />
      </div>

      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>

      <p class="flex items-center gap-2 text-body-small text-on-surface-variant">
        <IconLock class="size-4 flex-none" stroke-width="2.2" />
        Encrypted on this device before it syncs.
      </p>
    </form>

    <template #footer>
      <footer class="relative flex gap-3 bg-surface-container px-6 pt-4 pb-6">
        <OraSnackbar
          v-if="notice"
          :action="notice.undo ? 'Undo' : undefined"
          class="absolute inset-x-6 bottom-full"
          @action="undo"
        >
          <template #icon><IconCheck /></template>
          {{ notice.message }}
        </OraSnackbar>
        <OraButton
          v-if="!wallet.canManage"
          variant="outlined"
          size="m"
          class="flex-1!"
          @click="emit('close')"
        >
          Close
        </OraButton>
        <template v-else-if="wallet.sleeping && compact">
          <OraIconButton
            v-if="wallet.canRequestDelete"
            label="Delete wallet"
            variant="outlined"
            size="m"
            class="border-error! text-error!"
            aria-haspopup="dialog"
            :disabled="saving"
            @click="dialog.open('delete')"
          >
            <IconTrash />
          </OraIconButton>
          <OraIconButton
            label="Wake up"
            variant="outlined"
            size="m"
            class="border-outline!"
            aria-haspopup="dialog"
            :disabled="saving"
            @click="dialog.open('wake')"
          >
            <IconSun />
          </OraIconButton>
        </template>
        <OraButton
          v-else-if="wallet.sleeping"
          variant="outlined"
          size="m"
          class="flex-1! border-outline!"
          aria-haspopup="dialog"
          @click="dialog.open('wake')"
        >
          <IconSun class="size-5!" />
          Wake up
        </OraButton>
        <OraButton
          v-else
          variant="outlined"
          size="m"
          class="flex-1! border-error! text-error!"
          aria-haspopup="dialog"
          @click="dialog.open('sleep')"
        >
          <IconMoon class="size-5!" />
          Put to sleep
        </OraButton>
        <OraButton
          v-if="wallet.canManage"
          type="submit"
          size="m"
          class="flex-1!"
          :form="formId"
          :disabled="saving"
          :aria-busy="saving"
        >
          <IconCheck />
          Save
        </OraButton>
      </footer>

      <!-- Inside the sheet, so that this component keeps one root for the sheet's transition. -->
      <OraOverlay>
        <DeleteWalletDialog
          v-if="dialog.isOpen && dialog.payload === 'delete'"
          :wallet-name="wallet.name"
          :family="wallet.family"
          @close="dialog.close()"
          @confirm="requestDeletion"
        />
        <SleepWakeDialog
          v-else-if="dialog.isOpen && dialog.payload && dialog.payload !== 'delete'"
          :delete-requested="wallet.deleteRequested"
          :action="dialog.payload"
          :wallet-name="wallet.name"
          :family="wallet.family"
          @close="dialog.close()"
          @confirm="confirm"
        />
      </OraOverlay>
    </template>
  </OraModalSheet>
</template>
