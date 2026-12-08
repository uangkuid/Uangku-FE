<script setup lang="ts">
import { computed, ref, useId, type Component } from 'vue'
import ComingSoonLink from '@/core/designsystem/coming-soon-link/ComingSoonLink.vue'
import IconCamera from '@/core/designsystem/icons/IconCamera.vue'
import IconCalendar from '@/core/designsystem/icons/IconCalendar.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import IconDocument from '@/core/designsystem/icons/IconDocument.vue'
import IconFamily from '@/core/designsystem/icons/IconFamily.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import IconLogout from '@/core/designsystem/icons/IconLogout.vue'
import IconPassword from '@/core/designsystem/icons/IconPassword.vue'
import IconShield from '@/core/designsystem/icons/IconShield.vue'
import IconSliders from '@/core/designsystem/icons/IconSliders.vue'
import IconUser from '@/core/designsystem/icons/IconUser.vue'
import IconWallet from '@/core/designsystem/icons/IconWallet.vue'
import OraAvatar from '@/core/designsystem/avatar/OraAvatar.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import OraSwitch from '@/core/designsystem/switch/OraSwitch.vue'
import { userInitials } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '@/features/auth/di'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'

const emit = defineEmits<{ close: [] }>()

/** Shown under the cards, as the design has it. */
const APP_VERSION = 'v 0.0.1 (alpha-build)'

interface Row {
  label: string
  icon: Component
}

// None of these screens exists yet: the rows are placeholders until their routes do.
const cards: Row[][] = [
  [
    { label: 'Family', icon: IconFamily },
    { label: 'Wallet', icon: IconWallet },
    { label: 'Category', icon: IconSliders },
    { label: 'Secret Key', icon: IconKey },
  ],
  [
    { label: 'Personal Settings', icon: IconUser },
    { label: 'Date Settings', icon: IconCalendar },
  ],
]
const securityRows: Row[] = [
  { label: 'Change Password', icon: IconPassword },
  { label: 'Change Secret Key', icon: IconKey },
]

const session = useSessionStore()
const user = computed(() => session.user)
const pinLabelId = useId()

/** The sign-out request is on its way. */
const busy = ref(false)
const failure = ref('')

async function logout() {
  if (busy.value) return
  busy.value = true
  failure.value = ''
  try {
    // On success the session is gone: sessionWiring closes every overlay and goes to the login.
    await authUseCases.signOut()
  } catch (error) {
    failure.value = authErrorMessage(reasonOf(error))
  } finally {
    busy.value = false
  }
}
</script>

<!--
  My Account: the signed-in user and the account's settings, a side sheet (a bottom sheet on a
  phone) that the header's account button opens. Only Logout does anything yet.
-->
<template>
  <OraModalSheet title="My Account" overline="" @close="emit('close')">
    <div class="flex flex-col gap-4 px-7 pt-2 pb-6">
      <div class="flex items-center gap-4">
        <!-- The camera badge is the design's cue for changing the photo; there is no upload yet. -->
        <span class="relative flex-none">
          <OraAvatar
            :initials="userInitials(user?.name ?? '')"
            size="md"
            class="size-18! text-[24px]!"
          />
          <span
            aria-hidden="true"
            class="absolute right-0 bottom-0 flex size-6.5 items-center justify-center rounded-full border-2 border-surface-container-low bg-logo-blue text-on-logo-blue"
          >
            <IconCamera class="size-4" />
          </span>
        </span>
        <div class="flex min-w-0 flex-col gap-0.5">
          <span class="truncate text-title-medium font-semibold">{{ user?.name }}</span>
          <span v-if="user?.family" class="text-body-medium text-on-surface-variant">
            Family {{ user.family.role.toLowerCase() }}
          </span>
          <span class="truncate text-body-small text-on-surface-variant">{{ user?.email }}</span>
        </div>
      </div>

      <OraList v-for="(rows, index) in cards" :key="index">
        <OraListItem v-for="row in rows" :key="row.label" :as="ComingSoonLink">
          <template #leading
            ><component :is="row.icon" class="size-6 text-on-surface-variant"
          /></template>
          <template #headline>{{ row.label }}</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <OraList>
        <OraListItem>
          <template #leading><IconShield class="size-6 text-on-surface-variant" /></template>
          <template #headline><span :id="pinLabelId">Require PIN</span></template>
          <template #trailing>
            <OraSwitch
              :model-value="user?.isPinEnabled ?? false"
              disabled
              :aria-labelledby="pinLabelId"
            />
          </template>
        </OraListItem>
        <OraListItem v-for="row in securityRows" :key="row.label" :as="ComingSoonLink">
          <template #leading
            ><component :is="row.icon" class="size-6 text-on-surface-variant"
          /></template>
          <template #headline>{{ row.label }}</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <OraList>
        <OraListItem :as="ComingSoonLink">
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
          @click="logout"
        >
          <template #leading><IconLogout class="size-6" /></template>
          <template #headline>Logout</template>
          <template #trailing><IconChevronRight class="size-6" /></template>
        </OraListItem>
      </OraList>

      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>

      <p class="text-center text-body-small text-on-surface-variant">{{ APP_VERSION }}</p>
    </div>
  </OraModalSheet>
</template>
