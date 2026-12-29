<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import IconLaptop from '@/core/designsystem/icons/IconLaptop.vue'
import IconPhone from '@/core/designsystem/icons/IconPhone.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraDialog from '@/core/designsystem/dialog/OraDialog.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import type { DeviceSession } from '../../domain/model/DeviceSession'
import { useDevices } from '../composables/useDevices'
import { deviceActivity, UNKNOWN_DEVICE } from '../deviceCopy'

const emit = defineEmits<{ close: [] }>()

const { status, loadFailure, current, others, readAt, signingOut, failure, ...devices } =
  useDevices()
onMounted(devices.load)

/** What is being confirmed: one device, or all the others. Back leaves it while it is under way. */
const asking = useOverlay<DeviceSession | 'others'>(() => signingOut.value)
/** Told to screen readers, which would not notice a row that disappeared. */
const announcement = ref('')

const cards = computed(() => [
  { title: 'This device', devices: current.value ? [current.value] : [] },
  { title: 'Other devices', devices: others.value },
])
const target = computed(() =>
  asking.payload && asking.payload !== 'others' ? asking.payload : null,
)
const title = computed(() => {
  if (!target.value) return 'Sign out all other devices?'
  return `Sign out ${target.value.name ?? 'this unknown device'}?`
})

function ask(what: DeviceSession | 'others') {
  announcement.value = ''
  failure.value = ''
  asking.open(what)
}

/** The dialog stays until the server answers: nobody should take a device for gone too early. */
function cancel() {
  if (!signingOut.value) asking.close()
}

async function confirm() {
  const device = target.value
  const signedOut = await (device ? devices.signOut(device.id) : devices.signOutOthers())
  asking.close()
  if (!signedOut) return
  announcement.value = device
    ? `Signed out ${device.name ?? 'the unknown device'}.`
    : 'Signed out all other devices.'
}
</script>

<!--
  The devices signed in to the account, stacked over My Account. This one signs out with Logout
  there; any other is signed out here, after a dialog.
-->
<template>
  <OraModalSheet
    title="Devices"
    overline="My Account"
    :covered="asking.isOpen"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-3 px-7 pt-2 pb-6">
      <p class="text-body-medium text-on-surface-variant">
        You're signed in on these devices. If one isn't yours, sign it out, then change your
        password.
      </p>
      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>
      <p role="status" class="sr-only">{{ announcement }}</p>

      <template v-if="status === 'ready'">
        <section v-for="card in cards" :key="card.title" class="flex flex-col gap-3">
          <h3 class="text-title-medium font-semibold">{{ card.title }}</h3>
          <OraList v-if="card.devices.length" :aria-label="card.title">
            <OraListItem v-for="device in card.devices" :key="device.id">
              <template #leading>
                <component
                  :is="device.type === 'phone' || device.type === 'tablet' ? IconPhone : IconLaptop"
                  class="size-6 text-on-surface-variant"
                />
              </template>
              <template #headline>{{ device.name ?? UNKNOWN_DEVICE }}</template>
              <template #supporting>{{ deviceActivity(device, readAt) }}</template>
              <template v-if="!device.current" #trailing>
                <OraButton
                  variant="text"
                  size="xs"
                  aria-haspopup="dialog"
                  :aria-label="`Sign out ${device.name ?? UNKNOWN_DEVICE}`"
                  @click="ask(device)"
                >
                  Sign out
                </OraButton>
              </template>
            </OraListItem>
          </OraList>
          <p v-else class="text-body-medium text-on-surface-variant">
            No other devices are signed in.
          </p>
        </section>
      </template>
      <div v-else-if="status === 'error'" class="flex flex-col items-center gap-3 py-6">
        <p role="alert" class="text-center text-body-medium text-error">{{ loadFailure }}</p>
        <OraButton variant="tonal" size="s" @click="devices.load">Retry</OraButton>
      </div>
      <div v-else class="flex justify-center py-6">
        <OraLoadingIndicator label="Loading devices" />
      </div>
    </div>

    <template #footer>
      <footer
        v-if="status === 'ready' && others.length"
        class="flex bg-surface-container px-6 pt-4 pb-6 *:flex-1"
      >
        <OraButton variant="outlined" size="m" aria-haspopup="dialog" @click="ask('others')">
          Sign out all other devices
        </OraButton>
      </footer>
    </template>

    <OraOverlay>
      <OraDialog v-if="asking.isOpen" :title="title" @close="cancel">
        <template v-if="target">
          It's signed out the next time it connects. To use Orata there again, you'll need to sign
          in.
        </template>
        <template v-else>
          {{ others.length === 1 ? '1 device is' : `${others.length} devices are` }} signed out the
          next time {{ others.length === 1 ? 'it connects' : 'they connect' }}. You stay signed in
          here.
        </template>
        <template #actions>
          <OraButton variant="outlined" :disabled="signingOut" @click="cancel">Cancel</OraButton>
          <OraButton
            class="bg-error! text-on-error!"
            :disabled="signingOut"
            :aria-busy="signingOut"
            @click="confirm"
          >
            {{ target ? 'Sign out' : 'Sign out all' }}
          </OraButton>
        </template>
      </OraDialog>
    </OraOverlay>
  </OraModalSheet>
</template>
