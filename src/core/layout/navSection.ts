/** The navigation rail item a screen belongs to. */
export type NavSection = 'home' | 'transactions' | 'wallets' | 'report' | 'family'

declare module 'vue-router' {
  interface RouteMeta {
    /** Marks the navigation rail item that is current. */
    section?: NavSection
  }
}
