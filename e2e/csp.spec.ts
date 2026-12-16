import process from 'node:process'
import { CASH_ID, FAMILY, signIn } from './support/mockApi'
import { expect, test, type Page } from './support/test'

// The policy comes with the built app only; the dev server sends none.
// eslint-disable-next-line playwright/no-skipped-test
test.skip(!process.env.CI, 'Run with CI=1, against the preview server.')

const SIGNED_IN_SCREENS = [
  '/transactions',
  '/wallets',
  `/wallets/${CASH_ID}`,
  `/wallets/${CASH_ID}?tab=member`,
  '/report',
  '/family/start',
  '/family/create',
  '/family/create/kit',
  '/family/join',
  '/family/join/invitation',
  '/family/join/kit',
  '/design-system',
]

/** Moves inside the app: loading an address would lock the session. */
async function open(page: Page, path: string) {
  await page.evaluate(async (to) => {
    type App = { config: { globalProperties: { $router: { push(to: string): Promise<unknown> } } } }
    const root = document.querySelector('#app') as unknown as { __vue_app__: App }
    await root.__vue_app__.config.globalProperties.$router.push(to)
  }, path)
}

test('is sent as a header and written in the page', async ({ page, cspViolations }) => {
  const response = await page.goto('/login')

  const header = response!.headers()['content-security-policy']
  expect(header).toContain("script-src 'self';")
  expect(header).toContain("frame-ancestors 'none'")
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1)

  const ran = await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'window.injected = true'
    document.body.append(script)
    return 'injected' in window
  })
  expect(ran).toBe(false)
  // That violation was the point; anything else still fails the test.
  await expect.poll(() => cspViolations.length).toBeGreaterThan(0)
  expect(cspViolations.every((violation) => violation.startsWith('script-src'))).toBe(true)
  cspViolations.length = 0
})

test('lets every screen load its styles and fonts', async ({ page }) => {
  // Without a family: it is the one that may open the screens that start one.
  await signIn(page, '/')

  for (const path of SIGNED_IN_SCREENS) {
    await open(page, path)
    await expect(page).toHaveURL((url) => url.pathname + url.search === path)
    await expect(page.getByRole('heading').first()).toBeVisible()
  }
  // Fonts load once text uses them.
  await page.evaluate(() => document.fonts.ready)
})

test('lets the Family screen of a member load its styles', async ({ page }) => {
  await signIn(page, '/family', { family: FAMILY })

  await expect(page.getByRole('heading').first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
})
