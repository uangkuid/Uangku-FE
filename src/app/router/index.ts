import {
  createRouter,
  createWebHistory,
  type RouteLocationNormalized,
  type RouteRecordRaw,
} from 'vue-router'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import '@/core/layout/navSection'
import { authGuard } from '@/features/auth/presentation/guards/authGuard'
import {
  leavePasskeyOffer,
  passkeyOfferGuard,
} from '@/features/auth/presentation/guards/passkeyOfferGuard'
import {
  dropAbandonedRegistration,
  registrationGuard,
} from '@/features/auth/presentation/guards/registrationGuard'
import { familyGuard } from '@/features/family/presentation/guards/familyGuard'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('@/features/home/presentation/pages/HomePage.vue'),
    meta: { section: 'home' },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('@/features/auth/presentation/pages/LoginPage.vue'),
    meta: { public: true },
  },
  {
    path: '/register',
    name: 'register',
    component: () => import('@/features/auth/presentation/pages/RegisterPage.vue'),
    meta: { public: true },
  },
  {
    path: '/register/secret-key',
    name: 'secret-key',
    component: () => import('@/features/auth/presentation/pages/SecretKeyPage.vue'),
    meta: { public: true },
  },
  {
    path: '/register/verify-email',
    name: 'verify-email',
    component: () => import('@/features/auth/presentation/pages/VerifyEmailPage.vue'),
    meta: { public: true },
  },
  {
    path: '/register/emergency-kit',
    name: 'emergency-kit',
    component: () => import('@/features/auth/presentation/pages/EmergencyKitPage.vue'),
    meta: { public: true },
  },
  {
    path: '/add-passkey',
    name: 'passkey-offer',
    component: () => import('@/features/auth/presentation/pages/PasskeyOfferPage.vue'),
  },
  {
    path: '/transactions',
    name: 'transactions',
    component: () => import('@/features/transaction/presentation/pages/TransactionsPage.vue'),
    meta: { section: 'transactions' },
  },
  {
    path: '/wallets',
    name: 'wallets',
    component: () => import('@/features/wallet/presentation/pages/WalletsPage.vue'),
    meta: { section: 'wallets' },
  },
  {
    path: '/wallets/:id',
    name: 'wallet',
    component: () => import('@/features/wallet/presentation/pages/WalletDetailPage.vue'),
    props: (route) => ({ id: route.params.id, initialTab: route.query.tab }),
    meta: { section: 'wallets' },
  },
  {
    path: '/report',
    name: 'report',
    component: () => import('@/features/report/presentation/pages/ReportPage.vue'),
    meta: { section: 'report' },
  },
  {
    path: '/report/ledger/:account?',
    name: 'ledger',
    component: () => import('@/features/ledger/presentation/pages/GeneralLedgerPage.vue'),
    props: ({ params, query }) => ({
      account: params.account || undefined,
      book: query.book === 'family' ? 'family' : 'personal',
      view: query.view === 'journal' ? 'journal' : 'accounts',
    }),
    meta: { section: 'report' },
  },
  ...(['trial-balance', 'profit-and-loss', 'balance-sheet'] as const).map((report) => ({
    path: `/report/${report}`,
    name: report,
    component: () => import('@/features/ledger/presentation/pages/StatementPage.vue'),
    props: ({ query }: RouteLocationNormalized) => ({
      report,
      book: query.book === 'family' ? 'family' : 'personal',
    }),
    meta: { section: 'report' as const },
  })),
  {
    path: '/family',
    name: 'family',
    component: () => import('@/features/family/presentation/pages/FamilyPage.vue'),
    meta: { section: 'family' },
  },
  {
    path: '/family/start',
    name: 'family-start',
    component: () => import('@/features/family/presentation/pages/FamilyOnboardingPage.vue'),
    meta: { section: 'family' },
  },
  {
    path: '/family/create',
    name: 'family-create',
    component: () => import('@/features/family/presentation/pages/FamilyCreatePage.vue'),
    meta: { section: 'family' },
  },
  {
    path: '/family/create/kit',
    name: 'family-kit',
    component: () => import('@/features/family/presentation/pages/FamilyKitPage.vue'),
    meta: { section: 'family' },
  },
  {
    path: '/family/join',
    name: 'family-join',
    component: () => import('@/features/family/presentation/pages/FamilyJoinPage.vue'),
    meta: { section: 'family' },
  },
  {
    path: '/family/join/invitation',
    name: 'family-invitation',
    component: () => import('@/features/family/presentation/pages/FamilyInvitationPage.vue'),
    meta: { section: 'family' },
  },
  {
    path: '/family/join/kit',
    name: 'family-join-kit',
    component: () => import('@/features/family/presentation/pages/FamilyJoinKitPage.vue'),
    meta: { section: 'family' },
  },
  {
    path: '/design-system',
    name: 'design-system',
    component: () => import('@/features/design-system/presentation/pages/DesignSystemPage.vue'),
    meta: { public: true },
  },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: (_to, _from, savedPosition) => savedPosition ?? { top: 0 },
})

// While an overlay is open, Back only closes the one on top: the navigation is cancelled, and the
// router restores the history entry.
router.beforeEach(() => {
  const overlays = useOverlayStore()
  if (!overlays.isOpen) return true
  overlays.closeTop()
  return false
})

// Every screen except sign-in, sign-up and the design system needs an unlocked session.
router.beforeEach(authGuard)

// The sign-up steps open in order, and leaving them before the account exists drops the draft.
router.beforeEach(registrationGuard)

// A passkey is offered once, right after signing in with the password or signing up.
router.beforeEach(passkeyOfferGuard)

// `/family` needs a family; the screens that make or join one need none.
router.beforeEach(familyGuard)
router.afterEach((to, from, failure) => {
  if (failure) return
  dropAbandonedRegistration(to)
  leavePasskeyOffer(to, from)
})

export default router
