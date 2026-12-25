<script setup lang="ts">
import { computed } from 'vue'
import IconBell from '@/core/designsystem/icons/IconBell.vue'
import OraAvatar from '@/core/designsystem/avatar/OraAvatar.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import { useAccountSheetStore } from '@/core/layout/accountSheet'
import { userInitials } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'

defineProps<{
  /** Smaller buttons, for a phone header that is short of room. */
  compact?: boolean
}>()

const session = useSessionStore()
const accountSheet = useAccountSheetStore()
const name = computed(() => session.user?.name ?? '')
const initials = computed(() => userInitials(name.value))
</script>

<!--
  The actions at the end of a signed-in screen's heading: notifications, then the account as the last
  one, which opens the My Account sheet (App.vue renders it). Notifications has no screen yet,
  nor an endpoint that tells whether any is unread.
-->
<template>
  <div class="flex flex-none items-center gap-2">
    <OraIconButton
      label="Notifications"
      title="Notifications"
      :size="compact ? 'xs' : 's'"
      class="bg-surface-container-high text-on-surface!"
    >
      <IconBell />
    </OraIconButton>
    <OraIconButton
      :label="`Account, ${name}`"
      :title="name"
      :size="compact ? 'xs' : 's'"
      class="bg-primary-container text-on-primary-container!"
      aria-haspopup="dialog"
      @click="accountSheet.open()"
    >
      <OraAvatar
        :initials="initials"
        :src="session.user?.avatar"
        size="sm"
        class="size-full! bg-transparent! text-title-medium! font-semibold! text-on-primary-container!"
      />
    </OraIconButton>
  </div>
</template>
