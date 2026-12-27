<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import FamilyKeySheet from '@/features/family/presentation/components/FamilyKeySheet.vue'
import FamilyLockedPanel from '@/features/family/presentation/components/FamilyLockedPanel.vue'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import { addDays, toIso, monthPeriod } from '@/core/common/date'
import { useClock } from '@/core/common/useClock'
import { useIncomeDayStore } from '@/features/auth/presentation/stores/incomeDay'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import OutOfDateNotice from '@/features/transaction/presentation/components/OutOfDateNotice.vue'
import TransactionDetails from '@/features/transaction/presentation/components/TransactionDetails.vue'
import { useTransactionDetails } from '@/features/transaction/presentation/composables/useTransactionDetails'
import {
  noFilters,
  useTransactionFiltersStore,
} from '@/features/transaction/presentation/stores/transactionFilters'
import {
  scopesOf,
  useTransactionsStore,
} from '@/features/transaction/presentation/stores/transactions'
import { counted, rowOf } from '@/features/transaction/presentation/transactionEntry'
import { lastDays } from '@/features/wallet/presentation/walletMonth'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import CumulativeChart from '@/core/designsystem/chart/CumulativeChart.vue'
import ManageMembersSheet from '@/features/family/presentation/components/ManageMembersSheet.vue'
import OwnNameBanner from '@/features/family/presentation/components/OwnNameBanner.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import MemberVerifySheet from '@/features/family/presentation/components/MemberVerifySheet.vue'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import { sealedNameText } from '@/features/family/presentation/memberName'
import FamilySettingsSheet from '@/features/family/presentation/components/FamilySettingsSheet.vue'
import RotationSheet from '@/features/family/presentation/components/RotationSheet.vue'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { useSessionStore } from '@/core/session/sessionStore'
import InviteMemberSheet from '@/features/family/presentation/components/InviteMemberSheet.vue'
import IconEye from '@/core/designsystem/icons/IconEye.vue'
import IconPencil from '@/core/designsystem/icons/IconPencil.vue'
import IconUserPlus from '@/core/designsystem/icons/IconUserPlus.vue'
import OraHeaderActions from '@/core/layout/OraHeaderActions.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import ShapeBlob from '@/core/designsystem/shapes/ShapeBlob.vue'
import TransactionRow from '@/features/transaction/presentation/components/TransactionRow.vue'
import AddWalletTile from '@/features/wallet/presentation/components/AddWalletTile.vue'
import WalletCreateSheet from '@/features/wallet/presentation/components/WalletCreateSheet.vue'
import OraAvatar from '@/core/designsystem/avatar/OraAvatar.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraMaskedAmount from '@/core/designsystem/masked-amount/OraMaskedAmount.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import OraSleepingIcon from '@/core/designsystem/sleeping-icon/OraSleepingIcon.vue'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { formatRupiah } from '@/core/common/rupiah'

const wallets = useWalletsStore()
void wallets.load()
const invite = useOverlay()
const familyKey = useOverlay()
const verifyGranter = useOverlay()
const members = useOverlay()
const createWallet = useOverlay()
const router = useRouter()

function showWallet(id: string) {
  createWallet.close()
  router.push({ name: 'wallet', params: { id } })
}

const family = useFamilyStore()
void family.load()

/*
 * Someone may have joined with the invitation: read the members again once the sheet is closed, by
 * whatever way (Done, the close button, Escape or the Back action).
 */
watch(
  () => invite.isOpen,
  (open, wasOpen) => {
    if (wasOpen && !open) void family.refreshMembers().catch(() => undefined)
  },
)

const session = useSessionStore()
const settings = useOverlay()
const rotation = useOverlay()
/** Who was just removed, for the rotation that follows. */
const removedMember = ref<string>()

/** The member list replaces the sheet that asked for it, and so do the sheets it leads to. */
function openMembers() {
  settings.close()
  members.open()
}
function inviteFromMembers() {
  members.close()
  invite.open()
}
function rotateWithout(removed: string) {
  members.close()
  openRotation(removed)
}

function openRotation(removed?: string) {
  removedMember.value = removed
  rotation.open()
}

// Left the family, from here or another screen's sheet.
const overlays = useOverlayStore()
watch(
  // A sign-out also leaves no family: that one goes to the login screen instead.
  () => !!session.user && !family.hasFamily && !overlays.isOpen,
  (left) => {
    if (left) void router.replace({ name: 'family-start' })
  },
)

const locked = computed(() => family.locked)
const opening = computed(() => !locked.value && ['idle', 'loading'].includes(family.status))
/** Takes focus after a key is entered, when the panel's button that opened the sheet is gone. */
const heading = useTemplateRef('heading')

/** Hides the amounts from onlookers. */
const hidden = ref(false)
const MASK = 'Rp ••••••'
const amount = (value: number) => (hidden.value ? MASK : formatRupiah(value))

const shared = computed(() => wallets.list.filter((wallet) => wallet.family))
/** Null until the family's wallets are read: a zero would read as the balance. */
const total = computed(() =>
  wallets.familyStatus === 'ready'
    ? shared.value.reduce((sum, wallet) => sum + wallet.balance, 0)
    : null,
)
const partialTotal = computed(() => shared.value.some((wallet) => wallet.unreadable))
const unverifiedWallets = computed(() => shared.value.some((wallet) => wallet.unverified))

/* What everyone did in the family's wallets: the last days, and the biggest of the month. */
const DAYS = 7
const TOP = 5
const now = useClock()
const today = computed(() => toIso(now.value))
// The month starts on the day the user is paid.
const months = useIncomeDayStore()
void months.load()
const month = computed(() => monthPeriod(today.value, months.startDay))
const transactions = useTransactionsStore()
void useCategoriesStore().load()
const details = useTransactionDetails()
/* The two are read and fail apart: a month from payday can reach into a year the days do not. */
const dayScopes = computed(() => scopesOf(addDays(today.value, 1 - DAYS), today.value))
const monthScopes = computed(() => scopesOf(month.value.from, month.value.to))
const scopes = computed(() => [...new Set([...dayScopes.value, ...monthScopes.value])])
// Other members may have written since they were read.
void transactions.refreshFamily()
void wallets.refreshFamily()
watch(scopes, (wanted) => void transactions.load(wanted), { immediate: true })
const activity = computed(() => transactions.statusOf(dayScopes.value, ['family']))
const monthActivity = computed(() => transactions.statusOf(monthScopes.value, ['family']))
/** Whether the month's biggest can be named: its days are known, and all of them read. */
const ranked = computed(() => months.ready && monthActivity.value === 'ready')
const entries = computed(() => transactions.entries.filter((entry) => entry.family))
/** Null until they are read. */
const recent = computed(() =>
  activity.value === 'ready' ? lastDays(entries.value, today.value, DAYS) : null,
)
const monthEntries = computed(() =>
  counted(entries.value).filter(
    (entry) => entry.date >= month.value.from && entry.date <= month.value.to,
  ),
)
const topTransactions = computed(() =>
  monthEntries.value
    .filter((entry) => !entry.unreadable)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, TOP),
)
const unverifiedEntries = computed(() => entries.value.some((entry) => entry.unverified))

/** Those the transactions screen can be filtered by: without any, the filter would let all through. */
const openWallets = computed(() => shared.value.filter((wallet) => !wallet.unreadable))
const filters = useTransactionFiltersStore()
/** The transactions screen opens on the family wallets'. */
function filterByFamily() {
  filters.search = ''
  filters.apply({ ...noFilters(), wallets: openWallets.value.map((wallet) => wallet.id) })
}

/* The name only shows when it opened and its writer is trusted here (`name.state`). */
const familyName = computed(() => {
  const name = family.details?.name
  if (!name) return 'Your family'
  return sealedNameText(name, name.state === 'none' ? 'Your family' : 'Family')
})
/** The admin whose key grant this device does not trust yet: verify them, then open the family. */
const granter = computed(() => {
  const failure = family.failure
  return failure instanceof FamilyKeyError && failure.failure.reason === 'untrustedGranter'
    ? failure.failure.userId
    : null
})
const nameUnverified = computed(() => family.details?.name.state === 'unverified')
const memberCount = computed(() => family.details?.memberCount ?? family.members.length)
/** The avatars of the balance card: the real members, named only as far as their names can be trusted. */
const avatars = computed(() =>
  family.members.map((member) => ({
    id: member.userId,
    name: sealedNameText(member.name, 'Family member'),
    src: member.avatar,
  })),
)
const showRotation = computed(
  () => family.isAdmin && (family.keyState?.rotationRequired || family.details?.rotationRequired),
)
const avatarColors = [
  '',
  'bg-tertiary! text-on-tertiary!',
  'bg-success! text-on-success!',
  'bg-primary! text-on-primary!',
  'bg-secondary! text-on-secondary!',
]
</script>

<template>
  <OraPageShell>
    <main
      class="flex min-w-0 flex-1 flex-col gap-6 px-4 pt-8 pb-14 max-sm:gap-4 max-sm:pt-3 max-sm:pb-24 sm:px-10"
    >
      <header
        class="flex flex-wrap items-center justify-between gap-4 max-sm:gap-x-2 max-sm:gap-y-3"
      >
        <div class="flex flex-col gap-1 max-sm:min-w-0 max-sm:flex-1 max-sm:gap-0">
          <span
            class="inline-flex items-center gap-2 text-label-large text-on-surface-variant max-sm:text-body-small"
          >
            <FamilyIcon class="max-sm:hidden" />
            <!-- The count is the family's, so it is known only once the family has been read. -->
            <template v-if="family.status === 'ready'">
              Family · {{ memberCount }} {{ memberCount === 1 ? 'member' : 'members' }}
            </template>
            <template v-else>Family</template>
          </span>
          <h1
            ref="heading"
            tabindex="-1"
            class="font-display text-display-small font-bold outline-none max-sm:text-title-large max-sm:font-bold"
          >
            {{ locked || opening ? 'Family' : familyName }}
          </h1>
        </div>
        <div class="ml-auto flex flex-wrap items-center justify-end gap-4 max-sm:contents">
          <div
            v-if="family.hasFamily && !opening"
            class="flex justify-end gap-2 max-sm:order-last max-sm:basis-full"
          >
            <!-- Only admins invite; the server would refuse anyone else. -->
            <OraButton
              v-if="family.isAdmin && family.status === 'ready' && !locked"
              variant="tonal"
              class="max-sm:flex-1!"
              aria-haspopup="dialog"
              @click="invite.open()"
            >
              <IconUserPlus />
              Invite member
            </OraButton>
            <OraIconButton
              :label="family.isAdmin ? 'Edit family' : 'Family settings'"
              :title="family.isAdmin ? 'Edit family' : 'Family settings'"
              aria-haspopup="dialog"
              class="bg-surface-container-high text-on-surface!"
              @click="settings.open()"
            >
              <IconPencil />
            </OraIconButton>
          </div>
          <OraHeaderActions />
        </div>
      </header>

      <FamilyLockedPanel v-if="locked" @enter="familyKey.open()" @recheck="family.reload()" />

      <p v-else-if="opening" role="status" class="text-body-large text-on-surface-variant">
        Opening your family…
      </p>

      <div
        v-else-if="family.status === 'error'"
        class="flex items-center gap-3 rounded-corner-xl bg-surface-container-low px-4 py-3"
      >
        <span role="alert" class="flex-1 text-body-medium text-on-surface-variant">
          {{ familyErrorCopy(family.failure, 'open your family') }}
        </span>
        <OraButton v-if="granter" variant="tonal" size="s" @click="verifyGranter.open()">
          Verify admin
        </OraButton>
        <OraButton variant="tonal" size="s" @click="family.reload()">Retry</OraButton>
      </div>

      <template v-else>
        <OutOfDateNotice />
        <div
          v-if="family.stale"
          class="flex items-center gap-3 rounded-corner-xl bg-surface-container-low px-4 py-3"
        >
          <span role="alert" class="flex-1 text-body-medium text-on-surface-variant">
            Saved, but the family couldn't be read again, so this may be out of date.
          </span>
          <OraButton variant="tonal" size="s" @click="family.load()">Retry</OraButton>
        </div>
        <OraBanner v-if="nameUnverified" tone="warning" role="status">
          <div class="flex flex-wrap items-center gap-3">
            <span class="flex-1">
              The family's name was written by someone you haven't verified yet. Verify the members
              to read it.
            </span>
            <OraButton variant="tonal" size="s" aria-haspopup="dialog" @click="members.open()">
              Verify members
            </OraButton>
          </div>
        </OraBanner>
        <OraBanner v-if="showRotation" tone="warning" role="status">
          <div class="flex flex-wrap items-center gap-3">
            <span class="flex-1">
              Someone who could open the family key has left. Rotate the family key to keep them out
              for good.
            </span>
            <OraButton variant="tonal" size="s" aria-haspopup="dialog" @click="openRotation()">
              Rotate key
            </OraButton>
          </div>
        </OraBanner>
        <OwnNameBanner v-if="family.ownName === 'nameNeeded'" />

        <section
          aria-label="Family balance"
          class="relative flex flex-wrap items-center justify-between gap-6 overflow-hidden rounded-corner-xxl bg-primary-container px-9 py-8 text-on-primary-container max-sm:flex-col max-sm:items-stretch max-sm:gap-4 max-sm:rounded-card max-sm:p-5"
        >
          <ShapeBlob
            class="absolute -top-30 -right-15 size-80 origin-[50%_40%] animate-shape-drift text-tertiary-container opacity-45 motion-reduce:animate-none"
          />
          <div class="relative flex flex-col gap-2">
            <span class="text-title-medium opacity-85">
              {{ partialTotal ? 'Partial balance' : 'Total balance' }}
            </span>
            <div class="flex items-center gap-2">
              <OraMaskedAmount
                class="font-display text-headline-large font-bold tabular-nums sm:text-display-medium sm:font-bold"
                :value="total === null ? 'Rp …' : formatRupiah(total)"
                :mask="MASK"
                :masked="hidden"
              />
              <OraIconButton
                :label="hidden ? 'Show balance' : 'Hide balance'"
                :selected="hidden"
                class="text-on-primary-container!"
                @click="hidden = !hidden"
              >
                <IconEye :off="hidden" />
              </OraIconButton>
            </div>
            <span
              v-if="recent"
              class="flex flex-wrap items-center gap-3 text-body-medium opacity-90"
            >
              <span><span aria-hidden="true">↑</span> In {{ amount(recent.income) }}</span>
              <span><span aria-hidden="true">↓</span> Out {{ amount(recent.spending) }}</span>
              <span>last {{ DAYS }} days</span>
            </span>
          </div>
          <ul aria-label="Members" class="relative flex -space-x-3">
            <li v-for="(member, index) in avatars" :key="member.id" :title="member.name">
              <span class="sr-only">{{ member.name }}</span>
              <OraAvatar
                size="md"
                :initials="member.name.charAt(0)"
                :src="member.src"
                class="ring-3 ring-primary-container"
                :class="avatarColors[index % avatarColors.length]"
              />
            </li>
          </ul>
        </section>

        <section aria-labelledby="wallets-title" class="flex flex-col gap-3">
          <div class="flex items-center justify-between gap-3">
            <div class="flex flex-col gap-0.5">
              <h2 id="wallets-title" class="text-title-large font-semibold">Wallets</h2>
              <span class="text-body-medium text-on-surface-variant">
                The family wallets you have been added to.
              </span>
            </div>
            <OraButton :as="RouterLink" :to="{ name: 'wallets' }" variant="text">See all</OraButton>
          </div>
          <OraBanner v-if="unverifiedWallets" tone="warning" role="status">
            <div class="flex flex-wrap items-center gap-3">
              <span class="flex-1">
                Some wallets were written by someone you haven't verified yet. Verify the members to
                read them.
              </span>
              <OraButton variant="tonal" size="s" aria-haspopup="dialog" @click="members.open()">
                Verify members
              </OraButton>
            </div>
          </OraBanner>
          <p
            v-if="wallets.familyStatus === 'loading'"
            role="status"
            class="text-body-medium text-on-surface-variant"
          >
            Loading family wallets…
          </p>
          <p
            v-else-if="wallets.familyStatus === 'ready' && !shared.length && !wallets.shareWith"
            class="rounded-corner-xl bg-surface-container-low p-6 text-center text-body-medium text-on-surface-variant"
          >
            No family wallet yet. One shows here once its admin adds you.
          </p>
          <!-- On a phone the wallets form a row that is swiped sideways. -->
          <ul
            class="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-3 max-sm:-mx-4 max-sm:flex max-sm:overflow-x-auto max-sm:px-4 max-sm:py-1 max-sm:[scrollbar-width:none]"
          >
            <li v-for="wallet in shared" :key="wallet.id" class="flex max-sm:w-52 max-sm:flex-none">
              <RouterLink
                :to="{ name: 'wallet', params: { id: wallet.id } }"
                class="state-layer focus-ring transition-morph flex w-full flex-col justify-between gap-4 rounded-corner-xl bg-surface-container-low px-5 pt-5 pb-4.5 inset-ring inset-ring-outline-variant active:rounded-corner-lg"
              >
                <span class="flex items-center gap-2">
                  <span class="min-w-0 flex-1 truncate text-title-medium font-semibold">
                    {{ wallet.name }}
                  </span>
                  <FamilyIcon />
                  <OraSleepingIcon v-if="wallet.sleeping" />
                </span>
                <span class="flex flex-col gap-0.5">
                  <span class="text-label-medium text-on-surface-variant">{{ wallet.kind }}</span>
                  <span v-if="wallet.unreadable" class="text-body-medium text-on-surface-variant">
                    Can't be opened on this device
                  </span>
                  <OraMaskedAmount
                    v-else
                    class="font-display text-headline-small font-bold whitespace-nowrap tabular-nums max-sm:text-title-large max-sm:font-bold"
                    :value="formatRupiah(wallet.balance)"
                    :mask="MASK"
                    :masked="hidden"
                  />
                </span>
              </RouterLink>
            </li>
            <!-- Family admins only; the server refuses anyone else. -->
            <li v-if="wallets.shareWith" class="flex max-sm:w-52 max-sm:flex-none">
              <AddWalletTile
                label="Add family wallet"
                class="max-sm:min-h-0"
                @click="createWallet.open()"
              />
            </li>
          </ul>
          <div
            v-if="wallets.familyStatus === 'error'"
            class="flex items-center gap-3 rounded-corner-xl bg-surface-container-low px-4 py-3"
          >
            <span role="alert" class="flex-1 text-body-medium text-on-surface-variant">
              Couldn't load the family wallets
            </span>
            <OraButton variant="tonal" size="s" @click="wallets.load()">Retry</OraButton>
          </div>
        </section>

        <div
          class="grid grid-cols-1 items-start gap-6 max-sm:gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"
        >
          <OraCard class="gap-4 px-6 pt-6 pb-5 max-sm:px-4" aria-labelledby="chart-title">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="flex flex-col gap-0.5">
                <h2 id="chart-title" class="text-title-large font-semibold">
                  Family asset summary
                </h2>
                <span class="text-body-medium text-on-surface-variant">
                  Income and expenses of the last {{ DAYS }} days, added up day by day.
                </span>
                <span v-if="recent?.uncounted" class="text-body-medium text-on-surface-variant">
                  {{ recent.uncounted }}
                </span>
              </div>
              <span
                class="inline-flex items-center gap-3.5 pt-1.5 text-label-medium text-on-surface-variant"
              >
                <span class="inline-flex items-center gap-1.5">
                  <span class="h-0.75 w-3.5 rounded-full bg-success"></span>Income
                </span>
                <span class="inline-flex items-center gap-1.5">
                  <span class="h-0.75 w-3.5 rounded-full bg-error"></span>Expense
                </span>
              </span>
            </div>
            <CumulativeChart
              v-if="recent"
              class="mt-2"
              v-bind="recent.chart"
              :hidden="hidden"
              label="Family income and expenses by day"
            />
            <div
              v-else
              class="flex min-h-60 flex-col items-center justify-center gap-3 rounded-list-outer bg-surface-container-lowest p-7"
            >
              <template v-if="activity === 'error'">
                <span role="alert" class="text-body-medium text-on-surface-variant">
                  Couldn't load the family's transactions
                </span>
                <OraButton variant="tonal" @click="transactions.load(scopes)">Retry</OraButton>
              </template>
              <OraLoadingIndicator v-else label="Loading the family's transactions" />
            </div>
          </OraCard>

          <OraCard class="gap-3 px-4 pt-6 pb-4 max-sm:px-2" aria-labelledby="top-title">
            <div class="flex items-center justify-between gap-3 px-2">
              <div class="flex flex-col gap-0.5">
                <h2 id="top-title" class="text-title-large font-semibold">Top transactions</h2>
                <span class="text-body-medium text-on-surface-variant">
                  The biggest moves across family wallets this month.
                </span>
              </div>
              <OraButton
                v-if="ranked && entries.length && openWallets.length"
                :as="RouterLink"
                :to="{ name: 'transactions' }"
                variant="text"
                @click="filterByFamily"
              >
                See all
              </OraButton>
            </div>
            <div v-if="ranked && unverifiedEntries" class="flex flex-wrap items-center gap-3 px-2">
              <p class="flex-1 text-body-medium text-on-surface-variant">
                Some were written by someone you haven't verified yet. Verify the members to read
                them.
              </p>
              <OraButton variant="tonal" size="s" aria-haspopup="dialog" @click="members.open()">
                Verify members
              </OraButton>
            </div>
            <OraList v-if="ranked && topTransactions.length">
              <TransactionRow
                v-for="entry in topTransactions"
                :key="entry.id"
                v-bind="rowOf(entry)"
                :masked="hidden"
                @click="details.open(entry.id)"
              />
            </OraList>
            <p
              v-else-if="ranked"
              class="rounded-list-outer bg-surface-container-lowest p-7 text-center text-body-medium text-on-surface-variant"
            >
              {{
                monthEntries.length
                  ? "This month's transactions can't be opened on this device."
                  : 'No income or spending in the family wallets this month.'
              }}
            </p>
            <div
              v-else-if="monthActivity === 'error'"
              class="flex flex-col items-center gap-3 rounded-list-outer bg-surface-container-lowest p-7"
            >
              <span role="alert" class="text-body-medium text-on-surface-variant">
                Couldn't load this month's transactions
              </span>
              <OraButton variant="tonal" @click="transactions.load(scopes)">Retry</OraButton>
            </div>
          </OraCard>
        </div>
      </template>
    </main>
  </OraPageShell>

  <TransactionDetails :details="details" :hidden="hidden" />
  <OraOverlay>
    <FamilyKeySheet v-if="familyKey.isOpen" :return-focus="heading" @close="familyKey.close()" />
  </OraOverlay>
  <OraOverlay>
    <ManageMembersSheet
      v-if="members.isOpen"
      @close="members.close()"
      @invite="inviteFromMembers"
      @removed="rotateWithout"
    />
  </OraOverlay>
  <OraOverlay>
    <MemberVerifySheet
      v-if="verifyGranter.isOpen && granter"
      :user-id="granter"
      name="the admin who gave you the key"
      @close="verifyGranter.close()"
      @verified="family.reload()"
    />
  </OraOverlay>
  <OraOverlay>
    <FamilySettingsSheet
      v-if="settings.isOpen"
      @close="settings.close()"
      @rotate="(settings.close(), openRotation())"
      @members="openMembers"
    />
  </OraOverlay>
  <OraOverlay>
    <RotationSheet v-if="rotation.isOpen" :removed="removedMember" @close="rotation.close()" />
  </OraOverlay>
  <OraOverlay>
    <InviteMemberSheet v-if="invite.isOpen" @close="invite.close()" />
  </OraOverlay>
  <OraOverlay>
    <WalletCreateSheet
      v-if="createWallet.isOpen"
      default-family
      :wallets="wallets"
      @close="createWallet.close()"
      @show="showWallet"
    />
  </OraOverlay>
</template>
