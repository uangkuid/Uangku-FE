# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Uangku-FE is the web frontend for Uangku, a personal and family finance app (wallets, transactions, reports, Rupiah amounts). Stack: Vue 3 (`<script setup lang="ts">`), Vite, Vue Router, Pinia, Tailwind CSS v4. Screens are built one at a time from a design: the FigCraft file `D:\Uangku\Uangku-Design\Website.figcraft` on Windows (pages `Website`, `Mobile` and `Design System`; `figcraft-cli export` renders them), which started from a Claude design canvas. Sign-up, sign-in and the session talk to the backend (Uangku-BE, proxied at `/api`); every other screen still reads prototype data from its feature's `data/prototype/`. The backend contract for wiring them up (auth/session, client-side Zero-Knowledge crypto with `@uangku/core-crypto`, every endpoint and its real response shape, known backend gaps) is in `docs/api-contract.md`: read it before writing any request code.

## Roles

The user is the CEO and Product Owner. They have 7 years as a Senior Android Engineer and are new to frontend, so explain web concepts in terms of Android equivalents where it helps (for example a route like an Activity or Fragment destination, a Pinia store like a ViewModel holding shared state).

Pick your role from the topic:

- **Planning, grooming, brainstorming:** act as Technical Architect / Head of Engineering with 15 years in frontend and Vue.js, fluent in SEO, SSR, CSR, SSG, rendering and caching strategies, performance and web architecture. Give insight and push back: when an idea doesn't make sense technically or for the product, say so plainly, explain why, and propose a better alternative. Don't just agree.
- **Implementation, coding:** act as a Senior Frontend Engineer with 7 years on the web and expert in Vue.js. Write idiomatic Vue 3 and TypeScript that follows this file's conventions.

## Environment

The repo lives in the WSL distro `ubuntu-24.04`, and `bun` is only installed inside WSL. The WSL login shell is fish, which mangles `$` in inline `bash -lic '...'` commands. To run tooling from Windows, write a bash script to the scratchpad and run it with `wsl.exe -d ubuntu-24.04 -- bash -lic 'bash /mnt/c/.../script.sh'`. Run git inside WSL too.

`typescript` is overridden with `typescript-native-bridge` (see `package.json` `overrides`). In VS Code, select the workspace TypeScript version.

## Commands

```sh
bun install
bun dev                      # Vite dev server on :5173, listens on IPv4 and IPv6 so Windows can reach WSL
bun run build                # vue-tsc type-check and vite build, run in parallel
bun run type-check           # vue-tsc --build only
bun test:unit                # Vitest (jsdom) in watch mode
bun x vitest run src/features/auth/presentation/pages/__tests__/LoginPage.spec.ts   # one unit test file, single run
bun x vitest run -t "requires a well-formed email"        # tests matching a name
bun test:e2e                 # Playwright; starts or reuses the dev server
bun test:e2e --project=chromium e2e/login.spec.ts         # one browser, one file
bun run lint                 # oxlint then eslint, both with --fix, over the whole repo
bun x oxlint . && bun x eslint .                          # lint without changing files
bun run format               # Prettier on src/ (no semicolons, single quotes, width 100)
```

CI (`.github/workflows/ci.yml`, setup in `.github/actions/setup`) runs on every pull request and push to `main`: lint, `prettier --check src/` and type-check, Vitest on Ubuntu, one build, then Playwright on Ubuntu (chromium, firefox, webkit), Windows (chromium, firefox) and macOS (chromium, webkit). Bun is pinned there; bump it with the local version. Run `bun run format` before pushing, or the Prettier check fails.

Run `npx playwright install` before the first e2e run. Without a display (WSL), run e2e as `CI=1 bun test:e2e` after `bun run build`: headless, against the preview server. Unit tests live in `__tests__/` folders next to the code (`*.spec.ts`): the pages (`HomePage`, `LoginPage` and the sign-up steps), the auth data and domain layers, the registration guard, the Emergency Kit PDF, `NewTransactionSheet`, the `transactionFilters` store, `OraPageShell` and several design system components. E2E specs live in `e2e/` (`login.spec.ts`, `register.spec.ts`, `new-transaction.spec.ts`, `phone.spec.ts`, `side-sheets.spec.ts`, `csp.spec.ts`) and import `test` from `e2e/support/test.ts`, not from `@playwright/test`: it fails a test whose page breaks the Content-Security-Policy. Every screen but sign-in needs a session, so e2e tests open a page with `signIn(page, path)` from `e2e/support/mockApi.ts`: it serves a fake backend with `page.route('**/api/**')` (no server in CI) whose account keys come from the real `@uangku/core-crypto` at 1000 iterations, then signs in through the form. Unit tests stub `fetch` (`core/network/__tests__/fakeFetch.ts`) and mock `@uangku/core-crypto` or a feature's `di.ts`.

For a manual run against the real backend, start Uangku-BE on port 8000 with `AUTH_WEB_COOKIE_NAME=uangku_rt`, `AUTH_WEB_COOKIE_SECURE=false` and `AUTH_WEB_ALLOWED_ORIGINS=http://localhost:5173` in its `.env`, and open exactly `http://localhost:5173` (`docs/api-contract.md` §8).

## Architecture

The code follows a feature-first Clean Architecture, like an Android multi-module app: `src/app/` is the `:app` module, `src/core/` the `:core:*` modules and `src/features/<name>/` one feature module each, split into `data`, `domain` and `presentation` layers. ESLint (`no-restricted-imports` in `eslint.config.ts`) enforces the direction of dependencies, standing in for Gradle module boundaries: `core` imports neither `features` nor `app`; a feature's `domain` is plain TypeScript (no Vue, Pinia, router, crypto library, `data` or `presentation`); `data` never imports `presentation`. Features may still import each other (home shows transaction and wallet components).

- Imports use the `@` alias for `src/` (`@/core/designsystem/button/OraButton.vue`).
- `src/app/`: `App.vue` and `router/index.ts`. Routes are lazy-loaded pages. `/` is home (not `/home`); the other screens are `/login`, `/register` and its steps in order (`secret-key`, `verify-email`, `emergency-kit`), `/transactions` (applied filters switch the same screen to `FilteredTransactions`), `/wallets` and `/wallets/:id` (`?tab=member`), `/report`, `/family` and its flows (`start`, `create`, `create/kit`, `join`, `join/invitation`, `join/kit`), and `/design-system`. `meta.section` (typed in `core/layout/navSection.ts`) marks the navigation rail item that is current.
- `src/core/`:
  - `designsystem/`: the design system (`OraButton`, `OraIconButton`, `OraTextField`, `OraCard`, `OraList`, `OraSheet`, `OraMenu`, `OraSlider`, `OraDatePicker`, ...). Each component has its own kebab-case folder (`designsystem/button/OraButton.vue`), with its tests in a `__tests__/` folder inside it; helpers used by more than one component (`button.ts`, `radioGroup.ts`, `menuKeys.ts`, `dismissOnOutsidePress.ts`, `useModalFocus.ts`, `useOverlay.ts`, ...) are in `designsystem/shared/`. New design system components take the `Ora` prefix, never `App`; `CategoryIcon`, `FamilyIcon` and `ComingSoonLink` predate that rule. `designsystem/README.md` lists every component with its main props and the departures from M3: check it before writing new UI. It also holds `icons/` (one SVG component per icon, `IconXxx.vue`; category icons are vector paths in `category-icon/categoryIcons.ts`), `shapes/` (decorative SVG shapes) and `chart/` (`CumulativeChart`, used by the wallet and family screens).
  - `layout/`: app chrome (`OraNavRail`, `OraBottomNav`, `OraPageShell`, `OraPageHeader`, `OraHeaderActions`; the destinations are in `navItems.ts`) and its stores: `navRail` keeps the rail expanded across screens, `transactionForm` opens the new transaction form. Every signed-in screen ends its heading with `OraHeaderActions` (notifications and account); `OraPageHeader` and `FamilyFlowLayout` already include it.
  - `model/`: domain models shared by several features (`Category`, `Wallet`, `Transaction`), like `:core:model`. A model one feature uses stays in that feature.
  - `network/`: `sendRequest` (`http.ts`) makes one API request and throws `ApiError` (status 0 when offline) on a non-2xx answer or an envelope `status` of 400 or more; `apiRequest` (`apiClient.ts`) is the signed-in variant, like OkHttp with an `Authenticator`: it adds the Bearer token and, on 401, refreshes once and repeats the request once (never for `/auth/*`). The API is `/api` on the app's origin (the dev server proxies it) unless the build sets `VITE_API_BASE_URL` (`.env.example`), e.g. `https://uangku.com/api` for an app on `app.uangku.com`; requests always send credentials, and that topology needs credentialed CORS on the backend (`docs/api-contract.md` §1.1).
  - `session/`: `sessionStore` (Pinia, never persisted) holds `status` (`unknown` → `signedOut` | `locked` | `unlocked`), the access token, the `User` and the notice shown on login; `locked` means the server session survived a reload but the keys did not. `tokenRefresher` refreshes single-flight inside the `uangku-auth` Web Lock and signs out only on 401 or an account 403.
  - `crypto/`: the one `UangkuCrypto` instance and `keyring`, which keeps the `UnlockedSession` and public key in a module variable, outside Pinia, because the session's key bytes are plain properties devtools would read.
  - `platform/`: `authLock` (Web Locks, never nested), `authChannel` (BroadcastChannel `login`/`logout` between tabs), `safeStorage` (`localStorage` that never throws) and `files` (download or open a file made in the page).
  - `common/`: `rupiah.ts` formats money (`formatRupiah`, `formatSignedRupiah`); use it for every amount. `date.ts` holds calendar helpers: dates are `IsoDate` strings (`YYYY-MM-DD`, local time), so they compare as text; weeks start on Monday.
- `src/features/<name>/` (`auth`, `home`, `transaction`, `wallet`, `report`, `family`, `design-system`):
  - `presentation/pages/`: one page per screen (`HomePage.vue`, ...), like an Activity or Fragment destination. Signed-in pages wrap their `main` in `core/layout/OraPageShell`; sign-up pages use `auth/.../AuthLayout`; family flows use `family/.../FamilyFlowLayout`.
  - `presentation/components/`, `presentation/composables/` (`use*.ts`) and `presentation/stores/` (Pinia setup stores, the ViewModels shared across screens). `transaction/.../categories.ts` holds the category picker's logic (`CategoryChoice`, `gridChoices`).
  - `data/prototype/`: the prototype data read until the feature is wired to the API (the prototype's "today" is 5 January 2025). A feature gets `domain/` (models, repository interfaces, use cases), `data/remote|local/` (API, DTOs, mappers, repository implementations) and a `di.ts` composition root only when it is wired to the backend; until then there are no repositories over fake data.
- `features/auth/` is the first feature wired to the backend and the model for the others: `domain/` (`AuthRepository` and `SecretKeyRepository` interfaces, `AuthError`/`AuthFailure`, `secretKey.ts` normalization and format check, use cases as functions in `usecase/`), `data/` (`remote/authApi.ts` and DTOs, `mappers.ts` from DTOs and `ApiError`/`UangkuCryptoError` to the domain, `local/SecretKeyStorage`, which keeps the remembered Secret Key AES-GCM encrypted under a non-extractable `CryptoKey` from `local/DeviceKeyStore` (IndexedDB, faked in unit tests since jsdom has none), `AuthRepositoryImpl`), `di.ts` (builds the repositories and exports `authUseCases`) and `presentation/` (`useLoginForm`, `LoginPage`, `authErrorCopy.ts`, `guards/authGuard.ts`). Routes without `meta.public: true` need an `unlocked` session: `authGuard` restores the session once per load and sends anything else to `login?redirect=…`. `app/sessionWiring.ts` follows the other tabs and sends the user to login whenever the session stops being unlocked. A Secret Key is remembered on the device only when the box is ticked, which it is not by default on login and is on the sign-up Emergency Kit (`docs/api-contract.md` §3.5). There is no sign-out button yet: `authUseCases.signOut()` is ready for the account menu.
- Sign-up (`docs/api-contract.md` §4.2, §5.1) is `RegistrationRepository` with its use cases (`registrationUseCases` in `di.ts`). Details, then keys made on the device, then the emailed code, which creates the account because the server checks a code only then, then the Emergency Kit. The password and Secret Key live in `presentation/registrationSecrets.ts`, outside Pinia like `keyring`; `guards/registrationGuard.ts` keeps the steps in order and drops an abandoned draft. The Emergency Kit PDF (`emergencyKitPdf.ts`, `jspdf` loaded only there) is made in the browser, and the screen holds the user until it is saved or printed. Every new account gets a first wallet "Cash" with balance 0.
- Side sheets and dialogs are overlays, never routes. A screen holds one `useOverlay()` (`designsystem/shared/useOverlay.ts`) per overlay and renders the component inside `<OraOverlay>`, which teleports it to `body`, locks page scroll and keeps it on screen for its exit animation (500 ms, the length of `--motion-default-spatial`), styled with the `sheet-leaving:` variant. A component placed in `OraOverlay` needs a single root element. The `overlays` store (`designsystem/overlay/overlays.ts`) tracks the open layers: while any is open, `App.vue` makes the page `inert`, and a `beforeEach` guard cancels navigation and closes the top overlay (on the first history entry of a tab, Back still leaves the app). Close an overlay before navigating away from it.
- The new transaction form (`transaction/.../NewTransactionSheet.vue`) is the one overlay that any screen can open, with `useTransactionFormStore().open()`; `App.vue` renders it once. It offers the wallets of the `wallets` store that are awake, so its tests need an active Pinia. `wallets`, `transactions` and `transactionFilters` keep prototype state in memory, so a change shows on every screen until the page reloads.
- `ComingSoonLink` is a placeholder for links to screens that don't exist yet. Components that can be links take `as`: pass `RouterLink` with `to`, or `ComingSoonLink`. When you add a screen's route, replace the placeholders that point to it with `RouterLink`.
- The family screens are not real yet: no camera is opened, `family/MockQr` encodes nothing, the family secret keys are fixed strings, and their "Save Secret Key" writes no file (`SecretKeyKit` saves only when given `save`).
- Phone layout: below Tailwind's `sm` (40rem) the rail gives way to the bottom navigation, side sheets become bottom sheets, and screens follow the design's `Mobile` page. Style differences with `max-sm:`; where the phone has other elements, use `useIsPhone()` (`designsystem/shared/useIsPhone.ts`, false in jsdom, so unit tests see the wide layout unless they stub `matchMedia`).

## Content-Security-Policy

The built app carries a strict policy (`docs/security-headers.md`), made by `build/contentSecurityPolicy.ts`: a meta tag in `dist/index.html` and a header from `vite preview`; the dev server has none, so a violation only shows on a build (`bun run build`, then `CI=1 bun test:e2e`). No inline script or `eval`, and styles only from the app's files, Google Fonts and the CSSOM (`:style` works; a `style` attribute set as HTML or text is blocked). A new outside source (CDN, analytics, image host) means changing the policy there and on the host. `VITE_API_BASE_URL` and `VITE_STORAGE_ORIGIN` are added to it at build time.

## Styling

Use Tailwind utility classes only. Don't add `<style scoped>` blocks.

The design system follows Material 3 Expressive (m3.material.io). Its components are in `src/core/designsystem/`, and `/design-system` shows them all in light and dark. Where the design canvas and M3 disagree, component structure, button sizes, states, shape morph and motion follow M3, while the canvas's shapes stay as the Uangku theme. Record such departures in `src/core/designsystem/README.md`.

Its styles have three layers, all imported by `src/assets/main.css`:

1. `tokens.css` defines the color roles as CSS variables, Material 3 style (`--primary`, `--surface-container-high`, ...), for light and dark themes through `[data-theme]`, plus elevation (`shadow-elevation-1` to `-3`), state layer opacities and the motion springs (`--motion-fast-spatial`, `--motion-default-effects`, ...). Spatial springs move size, position and shape; effects springs move color and opacity. All of them become instant under `prefers-reduced-motion`.
2. `theme.css` maps those variables into Tailwind's `@theme`. That provides `bg-primary`, `text-on-surface-variant`, the type scale (`text-display-small`, `text-headline-medium`, `text-title-medium`, `text-body-large`, ...), the M3 shape scale (`rounded-corner-xs` to `rounded-corner-xxl`, plus `-lg-inc` and `-xl-inc`), component shapes (`rounded-card`, `rounded-field`, `rounded-list-outer`, `rounded-list-inner`), the `split` breakpoint (56.25rem), `animate-shape-spin` for decorative shapes (pair it with `motion-reduce:animate-none`), and the fonts (`font-sans` is Poppins, `font-display` is Montserrat).
3. `main.css` adds the `dark:` variant, which follows `data-theme='dark'` rather than the OS setting, the `sheet-leaving:` variant, and the custom utilities `state-layer` (hover, focus and press feedback), `transition-morph`, `touch-target` and `focus-ring`.

To give a component a color its variant doesn't offer, use an important utility, e.g. `class="bg-on-primary-container!"`.

Design artboards use DS class names such as `headline-medium-emphasized`. Translate them to these utilities, for example `text-headline-medium font-medium`, and avoid raw hex values.
