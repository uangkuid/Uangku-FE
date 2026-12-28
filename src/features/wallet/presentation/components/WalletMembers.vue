<script setup lang="ts">
import IconShield from '@/core/designsystem/icons/IconShield.vue'
import IconUserPlus from '@/core/designsystem/icons/IconUserPlus.vue'
import OraAvatar from '@/core/designsystem/avatar/OraAvatar.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import type { WalletPerson } from '@/features/wallet/presentation/walletPerson'

defineProps<{
  members: WalletPerson[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** The user is this wallet's admin. */
  canAdd: boolean
  /** The signed-in user, who is not offered to remove themself. */
  selfId?: string
}>()

defineEmits<{ add: []; retry: []; remove: [member: WalletPerson] }>()
</script>

<template>
  <OraCard class="gap-4 px-4 pt-6 pb-4" aria-labelledby="members-title">
    <div class="flex flex-wrap items-center justify-between gap-3 px-2">
      <div class="flex flex-col gap-1">
        <h2 id="members-title" class="text-title-large font-semibold">
          Members<template v-if="status === 'ready'"> · {{ members.length }}</template>
        </h2>
        <p class="text-body-medium text-on-surface-variant">Everyone here can open this wallet.</p>
      </div>
      <OraButton
        v-if="canAdd && status === 'ready'"
        aria-haspopup="dialog"
        class="max-sm:-ml-3 max-sm:bg-transparent! max-sm:text-primary!"
        @click="$emit('add')"
      >
        <IconUserPlus />
        Add member
      </OraButton>
    </div>

    <div v-if="status === 'error'" class="flex items-center gap-3 px-2">
      <span role="alert" class="flex-1 text-body-medium text-on-surface-variant">
        Couldn't load the members
      </span>
      <OraButton variant="tonal" size="s" @click="$emit('retry')">Retry</OraButton>
    </div>
    <p v-else-if="status !== 'ready'" role="status" class="px-2 text-body-medium">
      Loading members…
    </p>
    <OraList v-else>
      <OraListItem v-for="member in members" :key="member.id">
        <template #leading>
          <OraAvatar size="md" :initials="member.name.charAt(0)" :src="member.avatar" />
        </template>
        <template #headline>{{ member.name }}</template>
        <template #supporting>{{ member.detail }}</template>
        <template #trailing>
          <span
            class="inline-flex h-6 items-center rounded-full px-2.5 text-label-medium font-semibold"
            :class="
              member.admin
                ? 'bg-primary-container text-on-primary-container'
                : 'bg-surface-container-high text-on-surface-variant'
            "
          >
            {{ member.admin ? 'Wallet admin' : 'Member' }}
          </span>
          <OraButton
            v-if="canAdd && member.id !== selfId"
            variant="text"
            size="s"
            class="text-error!"
            :aria-label="`Remove ${member.name} from this wallet`"
            @click="$emit('remove', member)"
          >
            Remove
          </OraButton>
        </template>
      </OraListItem>
    </OraList>

    <p class="flex items-center gap-2 px-2 text-body-small text-on-surface-variant">
      <IconShield class="size-4 flex-none" />
      Shared with end-to-end encryption between members. Categories and dates are not encrypted.
    </p>
  </OraCard>
</template>
