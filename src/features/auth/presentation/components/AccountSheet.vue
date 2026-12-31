<script setup lang="ts">
import { computed, ref, useId, useTemplateRef, type Component } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import IconCamera from '@/core/designsystem/icons/IconCamera.vue'
import IconCalendar from '@/core/designsystem/icons/IconCalendar.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import IconDevices from '@/core/designsystem/icons/IconDevices.vue'
import IconDocument from '@/core/designsystem/icons/IconDocument.vue'
import IconFamily from '@/core/designsystem/icons/IconFamily.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import IconLogout from '@/core/designsystem/icons/IconLogout.vue'
import IconMoon from '@/core/designsystem/icons/IconMoon.vue'
import IconPasskey from '@/core/designsystem/icons/IconPasskey.vue'
import IconPassword from '@/core/designsystem/icons/IconPassword.vue'
import IconShield from '@/core/designsystem/icons/IconShield.vue'
import IconShieldCheck from '@/core/designsystem/icons/IconShieldCheck.vue'
import IconSliders from '@/core/designsystem/icons/IconSliders.vue'
import IconUser from '@/core/designsystem/icons/IconUser.vue'
import IconWallet from '@/core/designsystem/icons/IconWallet.vue'
import OraAvatar from '@/core/designsystem/avatar/OraAvatar.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import OraSwitch from '@/core/designsystem/switch/OraSwitch.vue'
import { useThemeStore } from '@/core/layout/theme'
import { userInitials } from '@/core/model'
import { offlineModeEnabled } from '@/core/platform/offlineMode'
import { useSessionStore } from '@/core/session/sessionStore'
import { decodePhoto, PHOTO_TYPES } from '@/features/auth/presentation/photoCanvas'
import { useChangeName } from '@/features/auth/presentation/composables/useChangeName'
import { isChangingPassword } from '@/features/auth/presentation/composables/useChangePassword'
import { useChangePhoto } from '@/features/auth/presentation/composables/useChangePhoto'
import { isChangingSecretKey } from '@/features/auth/presentation/composables/useChangeSecretKey'
import { useIncomeDay } from '@/features/auth/presentation/composables/useIncomeDay'
import { useLogout } from '@/features/auth/presentation/composables/useLogout'
import { isTurningOnPin } from '@/features/auth/presentation/composables/useSetPin'
import { isTurningOffPin } from '@/features/auth/presentation/composables/useTurnOffPin'
import type { PinEnableResult } from '@/features/auth/domain/model/Pin'
import OwnSafetyNumberSheet from '@/features/family/presentation/components/OwnSafetyNumberSheet.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraDialog from '@/core/designsystem/dialog/OraDialog.vue'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import CategoryListSheet from '@/features/category/presentation/components/CategoryListSheet.vue'
import { useOutboxStore } from '@/features/transaction/presentation/stores/outbox'
import ChangePasswordSheet from './ChangePasswordSheet.vue'
import ChangeSecretKeySheet from './ChangeSecretKeySheet.vue'
import DateSettingsSheet from './DateSettingsSheet.vue'
import DevicesSheet from './DevicesSheet.vue'
import EditNameSheet from './EditNameSheet.vue'
import InstallAppCard from './InstallAppCard.vue'
import PasskeysSheet from './PasskeysSheet.vue'
import PhotoCropSheet from './PhotoCropSheet.vue'
import PrivacyPolicySheet from './PrivacyPolicySheet.vue'
import SecretKeySheet from './SecretKeySheet.vue'
import SetPinSheet from './SetPinSheet.vue'
import TurnOffPinSheet from './TurnOffPinSheet.vue'

const emit = defineEmits<{ close: [] }>()

/** Shown under the cards, as the design has it. */
const APP_VERSION = 'v 0.0.1 (alpha-build)'

interface Row {
  label: string
  icon: Component
  /** The screen the row opens. */
  to?: RouteLocationRaw
  /** What the row opens over this sheet. */
  open?: () => void
}

const editName = useOverlay()
const dateSettings = useOverlay()
const safetyNumber = useOverlay()
const secretKey = useOverlay()
const category = useOverlay()
const privacyPolicy = useOverlay()
/** Sheets stacked over the category list. */
const aboveCategory = ref(0)
const session = useSessionStore()
const user = computed(() => session.user)
// Told here too when the change fails after its sheet was closed.
const { failure: nameFailure } = useChangeName()
const { failure: dateFailure } = useIncomeDay()

const cards = computed<Row[][]>(() => [
  [
    { label: 'Family', icon: IconFamily, to: { name: 'family' } },
    { label: 'Wallet', icon: IconWallet, to: { name: 'wallets' } },
    { label: 'Category', icon: IconSliders, open: () => category.open() },
    { label: 'Secret Key', icon: IconKey, open: () => secretKey.open() },
    // The number is compared with a member of the same family, so only they have a use for it.
    ...(user.value?.family
      ? [{ label: 'My Safety Number', icon: IconShieldCheck, open: () => safetyNumber.open() }]
      : []),
  ],
  [
    { label: 'Personal Settings', icon: IconUser, open: () => editName.open() },
    { label: 'Date Settings', icon: IconCalendar, open: () => dateSettings.open() },
  ],
])
const changePassword = useOverlay(isChangingPassword)
const changeSecretKey = useOverlay(isChangingSecretKey)
const devices = useOverlay()
const passkeys = useOverlay()
/** Sheets stacked over the passkeys. */
const abovePasskeys = ref(0)
const securityRows: Row[] = [
  { label: 'Passkeys', icon: IconPasskey, open: () => passkeys.open() },
  { label: 'Change Password', icon: IconPassword, open: () => changePassword.open() },
  { label: 'Change Secret Key', icon: IconKey, open: () => changeSecretKey.open() },
  { label: 'Devices', icon: IconDevices, open: () => devices.open() },
]

/** What an `OraListItem` needs to be the row's link or button. */
function rowAttrs({ to, open }: Row) {
  // The sheet closes in the same click, before the router's guards run: they cancel a navigation
  // while an overlay is open.
  if (to) return { as: RouterLink, to, onClick: () => emit('close') }
  return { as: 'button', class: 'w-full', 'aria-haspopup': 'dialog', onClick: open }
}

// The Require PIN switch only changes once the server has taken the change, made in a sheet.
const setPin = useOverlay(isTurningOnPin)
const turnOffPin = useOverlay(isTurningOffPin)
const pinNotice = ref('')
function onPinToggle(on: boolean) {
  pinNotice.value = ''
  if (on) setPin.open()
  else turnOffPin.open()
}
function onPinSet(result: PinEnableResult) {
  pinNotice.value =
    result === 'alreadyEnabled'
      ? 'A PIN was already on for this account. If you set it somewhere else, that PIN still applies.'
      : ''
  setPin.close()
}

const pinLabelId = useId()
const themeLabelId = useId()
const theme = useThemeStore()

// Shared with every sheet that is opened, so that a sign-out started from a sheet that has since
// been closed still shows as pending, or as failed, in the next one.
const { logout, pending: busy, failure } = useLogout()

// What was recorded here and not synced: signing out would lose it.
const outbox = useOutboxStore()
const copies = useSavedCopiesStore()
const askLogout = useOverlay()
const unsynced = computed(() => outbox.entries.length)
const unsyncedTitle = computed(() =>
  unsynced.value === 1 ? '1 transaction not synced' : `${unsynced.value} transactions not synced`,
)
const canSync = computed(() => copies.reachable && unsynced.value > outbox.unreadable.length)
/** Nobody knows whether anything would be lost, or not yet. */
const unknownQueue = computed(() => !outbox.loaded && !unsynced.value)
async function onLogout() {
  if (busy.value) return
  if (unknownQueue.value) await outbox.refresh()
  if (unsynced.value || unknownQueue.value) askLogout.open()
  else void logout()
}
function syncInstead() {
  askLogout.close()
  if (canSync.value) void outbox.retry()
}
function logoutAnyway() {
  askLogout.close()
  // Only what the dialog was about: another tab may still record something.
  void logout(outbox.entries.map(({ id }) => id))
}
/**
 * They can never be sent again, so also those that were sent once can go: that cannot store one twice.
 * When the device refuses, the outbox leaves them out and deletes them later.
 */
function dropUnreadable() {
  if (!user.value) return
  const ids = outbox.unreadable.map(({ id }) => id)
  void outbox.clear(user.value.id, ids)
}

// The photo: pick a file, crop it in a second sheet, upload the crop.
const { pending: photoPending, failure: photoFailure, fail: failPhoto } = useChangePhoto()
const fileInput = useTemplateRef('fileInput')
const crop = useOverlay<ImageBitmap>()

async function onPhotoPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // Cleared so that picking the same file again still fires `change`.
  input.value = ''
  if (!file) return
  failPhoto('')
  if (!PHOTO_TYPES.includes(file.type)) {
    failPhoto('Choose a JPEG, PNG or GIF photo.')
    return
  }
  try {
    crop.open(await decodePhoto(file))
  } catch {
    failPhoto("That file couldn't be read as a photo. Try another one.")
  }
}
</script>

<!--
  My Account: the signed-in user and the account's settings, a side sheet (a bottom sheet on a
  phone) that the header's account button opens.
-->
<template>
  <OraModalSheet
    title="My Account"
    overline=""
    :covered="
      crop.isOpen ||
      editName.isOpen ||
      dateSettings.isOpen ||
      safetyNumber.isOpen ||
      setPin.isOpen ||
      turnOffPin.isOpen ||
      secretKey.isOpen ||
      category.isOpen ||
      privacyPolicy.isOpen ||
      changePassword.isOpen ||
      changeSecretKey.isOpen ||
      devices.isOpen ||
      passkeys.isOpen ||
      askLogout.isOpen
    "
    :receded="
      category.isOpen
        ? 1 + aboveCategory
        : passkeys.isOpen
          ? 1 + abovePasskeys
          : crop.isOpen ||
            editName.isOpen ||
            dateSettings.isOpen ||
            safetyNumber.isOpen ||
            setPin.isOpen ||
            turnOffPin.isOpen ||
            secretKey.isOpen ||
            privacyPolicy.isOpen ||
            changePassword.isOpen ||
            changeSecretKey.isOpen ||
            devices.isOpen
    "
    @close="emit('close')"
  >
    <div class="flex flex-col gap-4 px-7 pt-2 pb-6">
      <div class="flex items-center gap-4">
        <span class="relative flex-none">
          <OraAvatar
            :initials="userInitials(user?.name ?? '')"
            :src="user?.avatar"
            size="md"
            class="size-18! text-[24px]!"
            :class="photoPending && 'opacity-50'"
          />
          <button
            type="button"
            aria-label="Change photo"
            :disabled="photoPending"
            :aria-busy="photoPending"
            class="focus-ring absolute right-0 bottom-0 flex size-6.5 items-center justify-center rounded-full border-2 border-surface-container-low bg-logo-blue text-on-logo-blue"
            @click="fileInput?.click()"
          >
            <IconCamera class="size-4" />
          </button>
          <input
            ref="fileInput"
            type="file"
            :accept="PHOTO_TYPES.join(',')"
            tabindex="-1"
            aria-hidden="true"
            class="sr-only"
            data-testid="photo-input"
            @change="onPhotoPicked"
          />
        </span>
        <div class="flex min-w-0 flex-col gap-0.5">
          <span class="truncate text-title-medium font-semibold">{{ user?.name }}</span>
          <span v-if="user?.family" class="text-body-medium text-on-surface-variant">
            Family {{ user.family.role.toLowerCase() }}
          </span>
          <span class="truncate text-body-small text-on-surface-variant">{{ user?.email }}</span>
        </div>
      </div>

      <section
        v-if="unsynced"
        aria-label="Sync"
        class="flex flex-col items-start gap-3 rounded-corner-xl bg-warning-container p-4 text-on-warning-container"
      >
        <div class="flex flex-col gap-1">
          <span class="text-title-small font-semibold">{{ unsyncedTitle }}</span>
          <span class="text-body-medium">
            {{
              copies.reachable
                ? 'Until they sync, only this device has them.'
                : 'They sync when you’re back online. Until then, only this device has them.'
            }}
          </span>
          <span v-if="outbox.unreadable.length" class="text-body-medium">
            {{ outbox.unreadable.length }} can’t be opened with your current keys, so
            {{ outbox.unreadable.length === 1 ? 'it' : 'they' }} can’t sync.
          </span>
        </div>
        <div v-if="canSync || outbox.unreadable.length" class="flex flex-wrap gap-2">
          <OraButton v-if="canSync" size="s" :disabled="outbox.syncing" @click="outbox.retry()">
            {{ outbox.syncing ? 'Syncing…' : 'Sync now' }}
          </OraButton>
          <OraButton
            v-if="outbox.unreadable.length"
            size="s"
            variant="tonal"
            @click="dropUnreadable"
          >
            Delete the unopened
          </OraButton>
        </div>
      </section>

      <OraList v-for="(rows, index) in cards" :key="index">
        <OraListItem v-for="row in rows" :key="row.label" v-bind="rowAttrs(row)">
          <template #leading
            ><component :is="row.icon" class="size-6 text-on-surface-variant"
          /></template>
          <template #headline>{{ row.label }}</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
        <!-- The settings card, the second one, ends with the theme of this device. -->
        <OraListItem v-if="index === 1">
          <template #leading><IconMoon class="size-6 text-on-surface-variant" /></template>
          <template #headline><span :id="themeLabelId">Dark Mode</span></template>
          <template #trailing>
            <OraSwitch
              :model-value="theme.dark"
              :aria-labelledby="themeLabelId"
              @update:model-value="theme.setDark"
            />
          </template>
        </OraListItem>
      </OraList>

      <InstallAppCard v-if="offlineModeEnabled()" />

      <OraList>
        <OraListItem>
          <template #leading><IconShield class="size-6 text-on-surface-variant" /></template>
          <template #headline><span :id="pinLabelId">Require PIN</span></template>
          <template #trailing>
            <OraSwitch
              :model-value="user?.isPinEnabled ?? false"
              :aria-labelledby="pinLabelId"
              aria-haspopup="dialog"
              @update:model-value="onPinToggle"
            />
          </template>
        </OraListItem>
        <OraListItem v-for="row in securityRows" :key="row.label" v-bind="rowAttrs(row)">
          <template #leading
            ><component :is="row.icon" class="size-6 text-on-surface-variant"
          /></template>
          <template #headline>{{ row.label }}</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <OraList>
        <OraListItem
          as="button"
          class="w-full"
          aria-haspopup="dialog"
          @click="privacyPolicy.open()"
        >
          <template #leading><IconDocument class="size-6 text-on-surface-variant" /></template>
          <template #headline>Privacy Policy</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <OraList>
        <OraListItem
          as="button"
          class="w-full text-error"
          :disabled="busy"
          :aria-busy="busy"
          @click="onLogout"
        >
          <template #leading><IconLogout class="size-6" /></template>
          <template #headline>Logout</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <p v-if="photoFailure" role="alert" class="text-body-medium text-error">
        {{ photoFailure }}
      </p>
      <p v-if="nameFailure && !editName.isOpen" role="alert" class="text-body-medium text-error">
        {{ nameFailure }}
      </p>
      <p
        v-if="dateFailure && !dateSettings.isOpen"
        role="alert"
        class="text-body-medium text-error"
      >
        {{ dateFailure }}
      </p>
      <p v-if="pinNotice" role="alert" class="text-body-medium text-error">{{ pinNotice }}</p>
      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>

      <p class="text-center text-body-small text-on-surface-variant">{{ APP_VERSION }}</p>
    </div>

    <OraOverlay>
      <PhotoCropSheet
        v-if="crop.isOpen && crop.payload"
        :image="crop.payload"
        @close="crop.close()"
      />
    </OraOverlay>
    <OraOverlay>
      <EditNameSheet v-if="editName.isOpen" @close="editName.close()" />
    </OraOverlay>
    <OraOverlay>
      <OraDialog
        v-if="askLogout.isOpen"
        :title="unknownQueue ? 'Couldn’t check for unsynced transactions' : unsyncedTitle"
        @close="askLogout.close()"
      >
        <template v-if="unknownQueue">
          This device may have some that aren’t synced. They stay here, and sync the next time you
          sign in on it.
        </template>
        <template v-else>
          Only this device has {{ unsynced === 1 ? 'it' : 'them' }}. If you sign out now,
          {{ unsynced === 1 ? 'it is' : 'they are' }} deleted.
        </template>
        <template #actions>
          <OraButton @click="syncInstead">{{ canSync ? 'Sync now' : 'Stay signed in' }}</OraButton>
          <OraButton variant="text" class="text-error!" @click="logoutAnyway">
            {{ unknownQueue ? 'Sign out' : 'Sign out and delete' }}
          </OraButton>
        </template>
      </OraDialog>
    </OraOverlay>
    <OraOverlay>
      <DateSettingsSheet v-if="dateSettings.isOpen" @close="dateSettings.close()" />
    </OraOverlay>
    <OraOverlay>
      <SetPinSheet v-if="setPin.isOpen" @close="setPin.close()" @done="onPinSet" />
    </OraOverlay>
    <OraOverlay>
      <TurnOffPinSheet
        v-if="turnOffPin.isOpen"
        @close="turnOffPin.close()"
        @done="turnOffPin.close()"
      />
    </OraOverlay>
    <OraOverlay>
      <ChangePasswordSheet v-if="changePassword.isOpen" @close="changePassword.close()" />
    </OraOverlay>
    <OraOverlay>
      <ChangeSecretKeySheet v-if="changeSecretKey.isOpen" @close="changeSecretKey.close()" />
    </OraOverlay>
    <OraOverlay>
      <DevicesSheet v-if="devices.isOpen" @close="devices.close()" />
    </OraOverlay>
    <OraOverlay>
      <PasskeysSheet
        v-if="passkeys.isOpen"
        @close="passkeys.close()"
        @stacked="abovePasskeys = $event"
      />
    </OraOverlay>
    <OraOverlay>
      <CategoryListSheet
        v-if="category.isOpen"
        @close="category.close()"
        @stacked="aboveCategory = $event"
      />
    </OraOverlay>
    <OraOverlay>
      <SecretKeySheet v-if="secretKey.isOpen" @close="secretKey.close()" />
    </OraOverlay>
    <OraOverlay>
      <PrivacyPolicySheet v-if="privacyPolicy.isOpen" @close="privacyPolicy.close()" />
    </OraOverlay>
    <OraOverlay>
      <OwnSafetyNumberSheet v-if="safetyNumber.isOpen" @close="safetyNumber.close()" />
    </OraOverlay>
  </OraModalSheet>
</template>
