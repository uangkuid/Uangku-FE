<script setup lang="ts">
import IconBell from '@/core/designsystem/icons/IconBell.vue'
import OraBadge from '@/core/designsystem/badge/OraBadge.vue'
import ComingSoonLink from '@/core/designsystem/coming-soon-link/ComingSoonLink.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
// TODO(auth): read the user from the session store once sign-in is wired.
// eslint-disable-next-line no-restricted-imports
import { homeData } from '@/features/home/data/prototype/home'

const { user } = homeData
</script>

<!--
  The actions at the end of a signed-in screen's heading: notifications, then the account as the last
  one. Neither has a screen yet.
-->
<template>
  <div class="flex flex-none items-center gap-2">
    <OraIconButton
      label="Notifications, 1 unread"
      title="Notifications"
      class="bg-surface-container-high text-on-surface!"
    >
      <IconBell />
      <OraBadge class="absolute top-2 right-2" />
    </OraIconButton>
    <OraIconButton
      :as="ComingSoonLink"
      :label="`Account, ${user.name}`"
      :title="`${user.name} · ${user.family}`"
      class="bg-primary-container text-on-primary-container!"
    >
      <span aria-hidden="true" class="text-title-medium font-semibold">{{ user.initials }}</span>
    </OraIconButton>
  </div>
</template>
