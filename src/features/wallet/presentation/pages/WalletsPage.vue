<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import OraPageHeader from '@/core/layout/OraPageHeader.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import WalletCard from '@/features/wallet/presentation/components/WalletCard.vue'
import WalletCreateSheet from '@/features/wallet/presentation/components/WalletCreateSheet.vue'
import WalletRow from '@/features/wallet/presentation/components/WalletRow.vue'
import WalletTotalCard from '@/features/wallet/presentation/components/WalletTotalCard.vue'
import OraAnimatedList from '@/core/designsystem/animated-list/OraAnimatedList.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraButtonGroup from '@/core/designsystem/button-group/OraButtonGroup.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import OraSearchField from '@/core/designsystem/search-field/OraSearchField.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'

type Filter = 'all' | 'personal' | 'family' | 'sleeping'

const router = useRouter()
const wallets = useWalletsStore()
const create = useOverlay()
const isPhone = useIsPhone()

wallets.load()

const filter = ref<Filter>('all')
const search = ref('')

const total = computed(() => wallets.list.reduce((sum, wallet) => sum + wallet.balance, 0))
const familyCount = computed(() => wallets.list.filter((wallet) => wallet.family).length)
// A single wallet has nothing to filter, and the Personal and Family groups only exist once the
// account has joined a family.
const filterOptions = computed(() => {
  const options: { value: Filter; label: string }[] = [{ value: 'all', label: 'All' }]
  if (familyCount.value) {
    options.push({ value: 'personal', label: 'Personal' }, { value: 'family', label: 'Family' })
  }
  options.push({ value: 'sleeping', label: 'Sleeping' })
  return options
})
const overline = computed(() => {
  if (wallets.status !== 'ready') return 'Wallets'
  const count = `${wallets.list.length} ${wallets.list.length === 1 ? 'wallet' : 'wallets'}`
  return familyCount.value ? `${count} · ${familyCount.value} shared with family` : count
})

const shown = computed(() => {
  const query = search.value.trim().toLowerCase()
  return wallets.list
    .map((wallet, index) => ({
      wallet,
      index,
      share: total.value ? (wallet.balance / total.value) * 100 : 0,
    }))
    .filter(({ wallet }) => {
      if (query && (wallet.unreadable || !wallet.name.toLowerCase().includes(query))) return false
      if (filter.value === 'personal') return !wallet.family
      if (filter.value === 'family') return wallet.family
      return filter.value !== 'sleeping' || wallet.sleeping
    })
})

function showWallet(id: string) {
  create.close()
  router.push({ name: 'wallet', params: { id } })
}
</script>

<template>
  <OraPageShell>
    <!-- On a phone the list, last on the screen, fills it down to the navigation. -->
    <main
      class="min-w-0 flex-1 px-4 pt-8 pb-14 max-sm:flex max-sm:flex-col max-sm:pt-3 max-sm:pb-0 sm:px-10"
    >
      <div class="mx-auto flex max-w-310 flex-col gap-6 max-sm:w-full max-sm:flex-1 max-sm:gap-4">
        <OraPageHeader :overline="isPhone ? undefined : overline" title="Wallet">
          <template v-if="isPhone" #phone>
            <OraIconButton
              label="New wallet"
              class="bg-surface-container-high text-on-surface!"
              aria-haspopup="dialog"
              :disabled="wallets.status !== 'ready'"
              @click="create.open()"
            >
              <IconPlus />
            </OraIconButton>
          </template>
          <OraButton
            size="m"
            aria-haspopup="dialog"
            :disabled="wallets.status !== 'ready'"
            @click="create.open()"
          >
            <IconPlus class="size-5!" stroke-width="2.4" />
            New wallet
          </OraButton>
        </OraPageHeader>

        <div
          v-if="wallets.status !== 'ready'"
          class="flex min-h-60 flex-col items-center justify-center gap-3 rounded-corner-xl bg-surface-container-low p-6 text-center"
        >
          <template v-if="wallets.status === 'error'">
            <p role="alert" class="text-body-large text-on-surface-variant">
              Couldn't load your wallets
            </p>
            <OraButton variant="tonal" @click="wallets.load()">Retry</OraButton>
          </template>
          <OraLoadingIndicator v-else label="Loading wallets" />
        </div>

        <template v-else>
          <WalletTotalCard :wallets="wallets.list" :unsynced="wallets.unsyncedIn(wallets.list)" />

          <div
            v-if="wallets.familyStatus === 'locked' || wallets.familyStatus === 'error'"
            role="status"
            class="flex items-center gap-3 rounded-corner-xl bg-surface-container-low px-4 py-3"
          >
            <span class="flex-1 text-body-medium text-on-surface-variant">
              {{
                wallets.familyStatus === 'locked'
                  ? 'Family wallets show once your family is open. They are not in this total.'
                  : "Couldn't load the family wallets. They are not in this total."
              }}
            </span>
            <OraButton
              v-if="wallets.familyStatus === 'locked'"
              :as="RouterLink"
              :to="{ name: 'family' }"
              variant="tonal"
              size="s"
            >
              Open family
            </OraButton>
            <OraButton v-else variant="tonal" size="s" @click="wallets.load()">Retry</OraButton>
          </div>
          <p
            v-else-if="wallets.familyStatus === 'loading'"
            role="status"
            class="text-body-medium text-on-surface-variant"
          >
            Loading family wallets…
          </p>

          <div class="flex flex-wrap items-center gap-3 max-sm:flex-col max-sm:items-stretch">
            <OraSearchField
              v-model="search"
              variant="filled"
              class="sm:flex-[1_1_320px]"
              label="Search wallets"
              placeholder="Search wallet"
            />
            <OraButtonGroup
              v-if="wallets.list.length > 1"
              label="Filter wallets"
              size="m"
              :fill="isPhone"
              :options="filterOptions"
              :selected="filter"
              @select="filter = $event"
            />
          </div>

          <!--
            The list stays when nothing matches, so the last wallets can fade out. Empty, it takes
            no room, and the message waits for them.
          -->
          <div class="flex flex-col max-sm:flex-1">
            <OraCard
              v-if="isPhone"
              as="div"
              class="-mx-4 rounded-b-none px-4"
              :class="shown.length ? 'flex-1 pt-4 pb-24' : 'bg-transparent!'"
            >
              <OraList animated>
                <WalletRow v-for="item in shown" :key="item.wallet.id" v-bind="item" />
              </OraList>
            </OraCard>
            <OraAnimatedList
              v-else
              class="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-3.5"
            >
              <WalletCard v-for="item in shown" :key="item.wallet.id" v-bind="item" />
            </OraAnimatedList>
            <Transition
              enter-active-class="motion-safe:[transition:opacity_var(--motion-default-effects)_150ms]"
              enter-from-class="opacity-0"
            >
              <p
                v-if="!shown.length"
                class="rounded-corner-xl bg-surface-container-low p-6 text-center text-body-large text-on-surface-variant"
              >
                No wallets match this filter.
              </p>
            </Transition>
          </div>
        </template>
      </div>
    </main>
  </OraPageShell>

  <OraOverlay>
    <WalletCreateSheet
      v-if="create.isOpen"
      :wallets="wallets"
      @close="create.close()"
      @show="showWallet"
    />
  </OraOverlay>
</template>
