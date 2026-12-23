<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import CumulativeChart from '@/core/designsystem/chart/CumulativeChart.vue'
import IconArrowLeft from '@/core/designsystem/icons/IconArrowLeft.vue'
import IconFamily from '@/core/designsystem/icons/IconFamily.vue'
import IconPencil from '@/core/designsystem/icons/IconPencil.vue'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import IconSummary from '@/core/designsystem/icons/IconSummary.vue'
import OraHeaderActions from '@/core/layout/OraHeaderActions.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import AddMemberSheet from '@/features/wallet/presentation/components/AddMemberSheet.vue'
import WalletBalanceCard from '@/features/wallet/presentation/components/WalletBalanceCard.vue'
import WalletEditSheet from '@/features/wallet/presentation/components/WalletEditSheet.vue'
import { walletLook } from '@/features/wallet/presentation/components/walletLook'
import WalletMembers from '@/features/wallet/presentation/components/WalletMembers.vue'
import WalletRecentTransactions from '@/features/wallet/presentation/components/WalletRecentTransactions.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import OraDialog from '@/core/designsystem/dialog/OraDialog.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import OraSleepingIcon from '@/core/designsystem/sleeping-icon/OraSleepingIcon.vue'
import OraSnackbar from '@/core/designsystem/snackbar/OraSnackbar.vue'
import OraTabs from '@/core/designsystem/tabs/OraTabs.vue'
import { walletActivity } from '@/features/wallet/data/prototype/wallets'
import { sealedNameText } from '@/features/family/presentation/memberName'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import { useWalletMembers } from '@/features/wallet/presentation/composables/useWalletMembers'
import { walletErrorCopy } from '@/features/wallet/presentation/walletErrorCopy'
import type { WalletPerson } from '@/features/wallet/presentation/walletPerson'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'

const props = defineProps<{
  id: string
  /** Opens on the member tab, which only family wallets have. */
  initialTab?: string
}>()

type Tab = 'summary' | 'member'
const tabs = [
  { value: 'summary' as const, label: 'Summary', icon: IconSummary },
  { value: 'member' as const, label: 'Member', icon: IconFamily },
]

const router = useRouter()
const wallets = useWalletsStore()
const transactionForm = useTransactionFormStore()
const editing = useOverlay()
const adding = useOverlay()
const isPhone = useIsPhone()
const panelId = useId()

const wallet = computed(() => wallets.find(props.id))
const look = computed(
  () => wallet.value && walletLook(wallet.value, wallets.list.indexOf(wallet.value)),
)

const tab = ref<Tab>('summary')
const hidden = ref(false)
/** Confirms the last members added. */
const notice = ref('')

watch(
  () => props.id,
  () => {
    tab.value = props.initialTab === 'member' ? 'member' : 'summary'
    notice.value = ''
    // Opened from its address, before the list was read.
    if (!wallet.value) void wallets.load()
  },
  { immediate: true },
)

// Only a wallet that is not in the lists read sends the user back to them; while a list is on its
// way, or after it failed (the page offers a Retry), the page stays. The check follows the current
// id, and stops with the page, so a lookup for a wallet left behind never redirects.
watch(
  () => wallets.complete && !wallet.value,
  (missing) => {
    if (missing) router.replace({ name: 'wallets' })
  },
  { immediate: true },
)

/** A wallet with no money in it, such as a new one, has no activity to show. */
const activity = computed(() => {
  if (wallet.value?.balance) return walletActivity
  const nothing = walletActivity.chart.days.map(() => 0)
  return {
    income: 0,
    spending: 0,
    chart: { ...walletActivity.chart, income: nothing, spending: nothing },
    transactions: [],
  }
})

/* Who is on a family wallet. The names are the family's: the backend only knows their ids. */
const family = useFamilyStore()
const roster = useWalletMembers(() => (wallet.value?.family ? wallet.value.id : null))

/** A wallet's member as the family knows them; only a trusted name is shown. */
function person(userId: string, avatar: string | null, admin: boolean): WalletPerson {
  const known = family.members.find((member) => member.userId === userId)
  return {
    id: userId,
    name: known ? sealedNameText(known.name, 'Family member') : 'Family member',
    detail: known
      ? `Family ${known.role.toLowerCase()}${known.name.state === 'unverified' ? ' · name not verified' : ''}`
      : 'In your family',
    avatar,
    admin,
  }
}

const members = computed(() =>
  roster.members.value.map((member) => person(member.userId, member.avatar, member.admin)),
)
const candidates = computed(() => {
  const on = new Set(roster.members.value.map((member) => member.userId))
  return family.members
    .filter((member) => !on.has(member.userId))
    .map((member) => person(member.userId, member.avatar, false))
})

const saving = ref(false)
const failure = ref('')
/** Counts the sheets opened: an add finishing late must not close a newer one. */
let sheets = 0

function openAdd() {
  sheets++
  notice.value = ''
  failure.value = ''
  // Someone may have joined since the family was read.
  void family.refreshMembers().catch(() => undefined)
  adding.open()
}

const session = useSessionStore()
const removing = useOverlay()
/** Who is being asked about. */
const leaver = ref<WalletPerson | null>(null)
/** Why removing failed. */
const removeFailure = ref('')

function askRemove(member: WalletPerson) {
  notice.value = ''
  removeFailure.value = ''
  leaver.value = member
  removing.open()
}

/** Members whose removal is on its way: their rows stay until the list is read again. */
const leaving = new Set<string>()
async function removeMember() {
  const member = leaver.value
  removing.close()
  if (!member || leaving.has(member.id)) return
  leaving.add(member.id)
  try {
    await roster.remove(member.id)
    notice.value = `${member.name} removed from this wallet`
  } catch (cause) {
    removeFailure.value = walletErrorCopy(cause, 'remove them')
  } finally {
    leaving.delete(member.id)
  }
}

async function addMembers(userIds: string[]) {
  const sheet = sheets
  saving.value = true
  failure.value = ''
  try {
    await roster.add(userIds)
    if (sheet === sheets) adding.close()
    notice.value = `${userIds.length} ${userIds.length > 1 ? 'members' : 'member'} added`
  } catch (cause) {
    failure.value = walletErrorCopy(cause, 'add the members')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <OraPageShell>
    <main
      v-if="wallet && look"
      class="flex min-w-0 flex-1 flex-col gap-6 px-4 pt-6 pb-14 max-sm:gap-4 max-sm:pt-3 max-sm:pb-24 sm:px-10"
    >
      <!-- On a phone: the way back, the name and the pencil that edits the wallet, then its tags. -->
      <header class="flex flex-wrap items-center gap-4 max-sm:gap-x-2 max-sm:gap-y-2">
        <OraIconButton
          :as="RouterLink"
          :to="{ name: 'wallets' }"
          label="Back to wallets"
          class="bg-surface-container-high text-on-surface! max-sm:order-1 max-sm:-ml-2 max-sm:bg-transparent"
        >
          <IconArrowLeft />
        </OraIconButton>
        <span
          aria-hidden="true"
          class="flex size-14 items-center justify-center text-title-medium font-semibold max-sm:hidden"
          :class="[look.glyph, wallet.family ? 'rounded-[50%_50%_50%_18px]' : 'rounded-full']"
        >
          {{ wallet.glyph }}
        </span>
        <div class="flex min-w-0 flex-col gap-1 max-sm:order-2 max-sm:flex-1 max-sm:gap-0">
          <span class="text-label-large text-on-surface-variant max-sm:text-body-small">
            Wallets
          </span>
          <h1
            class="font-display text-display-small font-bold tracking-[-0.5px] max-sm:text-title-large max-sm:font-bold"
          >
            {{ wallet.name }}
          </h1>
        </div>
        <span
          v-if="wallet.family"
          class="inline-flex h-8 items-center gap-1.5 rounded-full bg-tertiary-container pr-3 pl-2 text-label-large font-semibold text-on-tertiary-container max-sm:order-6"
        >
          <IconFamily class="size-4.5" />
          Family
        </span>
        <OraSleepingIcon v-if="wallet.sleeping" class="max-sm:order-7" />
        <span aria-hidden="true" class="order-4 basis-full sm:hidden"></span>
        <div class="ml-auto flex flex-wrap items-center justify-end gap-4 max-sm:contents">
          <!-- A phone edits with the pencil in the app bar and adds transactions with the FAB. -->
          <div v-if="!isPhone" class="flex flex-wrap gap-2">
            <OraButton
              variant="outlined"
              size="s"
              class="text-on-surface!"
              aria-haspopup="dialog"
              @click="editing.open()"
            >
              <IconPencil />
              Edit wallet
            </OraButton>
            <OraButton
              aria-haspopup="dialog"
              :disabled="wallet.sleeping"
              :title="wallet.sleeping ? 'Wake the wallet up to add a transaction' : undefined"
              @click="transactionForm.open()"
            >
              <IconPlus stroke-width="2.4" />
              Add transaction
            </OraButton>
          </div>
          <OraHeaderActions v-if="!isPhone" />
          <OraIconButton
            v-else
            label="Edit wallet"
            aria-haspopup="dialog"
            class="order-3 text-on-surface-variant!"
            @click="editing.open()"
          >
            <IconPencil />
          </OraIconButton>
        </div>
      </header>

      <OraTabs
        v-if="wallet.family"
        v-model="tab"
        class="max-sm:*:flex-1 max-sm:*:justify-center"
        label="Wallet sections"
        :panel-id="panelId"
        :options="tabs"
      />

      <div :id="panelId" :role="wallet.family ? 'tabpanel' : undefined">
        <div
          v-if="!wallet.family || tab === 'summary'"
          class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]"
        >
          <div class="flex min-w-0 flex-col gap-4">
            <WalletBalanceCard
              v-model:hidden="hidden"
              :balance="wallet.unreadable ? null : wallet.balance"
              :income="activity.income"
              :spending="activity.spending"
            />

            <OraCard
              class="gap-18 pt-6 pr-8 pb-5 pl-7 max-sm:gap-5 max-sm:px-4"
              aria-labelledby="asset-title"
            >
              <div class="flex flex-wrap items-start justify-between gap-4">
                <div class="flex flex-col gap-1">
                  <h2 id="asset-title" class="text-title-large font-semibold">Asset Summary</h2>
                  <p class="text-body-medium text-on-surface-variant">
                    Track your income and expenses this month.
                  </p>
                </div>
                <div class="flex gap-2 text-label-large">
                  <span
                    class="inline-flex h-8 items-center gap-2 rounded-full bg-success-container px-3 text-on-success-container"
                  >
                    <span class="h-1 w-3.5 rounded-full bg-success"></span>Income
                  </span>
                  <span
                    class="inline-flex h-8 items-center gap-2 rounded-full bg-error-container px-3 text-on-error-container"
                  >
                    <span class="h-1 w-3.5 rounded-full bg-error"></span>Expense
                  </span>
                </div>
              </div>
              <CumulativeChart
                v-bind="activity.chart"
                :tooltip-above="!isPhone"
                :hidden="hidden"
                label="Cumulative income and expenses from 22 to 29 July"
              />
            </OraCard>
          </div>

          <WalletRecentTransactions
            :transactions="activity.transactions"
            :show-author="wallet.family"
            :hidden="hidden"
          />
        </div>

        <p
          v-if="wallet.family && tab === 'member' && removeFailure"
          role="alert"
          class="mb-3 text-body-medium text-error"
        >
          {{ removeFailure }}
        </p>
        <WalletMembers
          v-if="wallet.family && tab === 'member'"
          :self-id="session.user?.id"
          @remove="askRemove"
          :members="members"
          :status="roster.status.value"
          :can-add="wallet.canManage"
          @add="openAdd"
          @retry="roster.load()"
        />
      </div>

      <OraSnackbar
        v-if="notice"
        action="OK"
        class="fixed bottom-8 left-1/2 z-40 w-max max-w-[calc(100%-32px)] -translate-x-1/2 max-sm:bottom-24"
        @action="notice = ''"
      >
        {{ notice }}
      </OraSnackbar>
    </main>
    <!-- Opened from its address: the wallets are still on their way, or could not be read. -->
    <main v-else class="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 p-10">
      <template v-if="wallets.status === 'error' || wallets.familyStatus === 'error'">
        <p role="alert" class="text-body-large text-on-surface-variant">
          Couldn't load this wallet
        </p>
        <OraButton variant="tonal" @click="wallets.load()">Retry</OraButton>
      </template>
      <OraLoadingIndicator v-else label="Loading wallet" />
    </main>
  </OraPageShell>

  <OraOverlay>
    <WalletEditSheet
      v-if="editing.isOpen && wallet"
      :wallet="wallet"
      :wallets="wallets"
      @close="editing.close()"
    />
  </OraOverlay>
  <OraOverlay>
    <OraDialog v-if="removing.isOpen && leaver" title="Remove member?" @close="removing.close()">
      {{ leaver.name }} can no longer open this wallet. You can add them again later.
      <template #actions>
        <OraButton variant="outlined" @click="removing.close()">Cancel</OraButton>
        <OraButton class="bg-error! text-on-error!" @click="removeMember">Remove</OraButton>
      </template>
    </OraDialog>
  </OraOverlay>
  <OraOverlay>
    <AddMemberSheet
      v-if="adding.isOpen && wallet"
      :wallet-name="wallet.name"
      :candidates="candidates"
      :saving="saving"
      :failure="failure"
      @close="adding.close()"
      @add="addMembers"
    />
  </OraOverlay>
</template>
