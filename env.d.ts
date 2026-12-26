/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * The API's base URL, `/api` on the app's own origin when unset. Set it for an API on another
   * origin of the same site, e.g. `https://uangku.com/api` (`docs/api-contract.md` §1.1).
   */
  readonly VITE_API_BASE_URL?: string
  /** `true` turns offline mode on (`docs/offline-mode-plan.md`). */
  readonly VITE_OFFLINE_MODE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
