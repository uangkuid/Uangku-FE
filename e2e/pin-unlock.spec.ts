import process from 'node:process'
import type { Page, Route } from '@playwright/test'
import { ACCOUNT, mockBackend, SIGN_UP_CODE, unlock } from './support/mockApi'
import { expect, test } from './support/test'

const PIN = '246810'

// Deriving keys at 600 000 rounds several times takes a while on a slow machine.
test.slow()

/** Signs in on a device that remembers the Secret Key, and turns the PIN on. */
async function signInAndSetPin(page: Page) {
  const backend = await mockBackend(page)
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page, { remember: true })

  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  await page.getByRole('switch', { name: 'Require PIN' }).click()
  const sheet = page.getByRole('dialog', { name: 'Set PIN' })
  await sheet.getByRole('textbox', { name: 'New PIN' }).fill(PIN)
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await sheet.getByRole('textbox', { name: 'Confirm PIN' }).fill(PIN)
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await sheet.getByRole('textbox', { name: 'Verification code' }).fill(SIGN_UP_CODE)
  await sheet.getByRole('button', { name: 'Turn on PIN' }).click()
  await expect(sheet).toHaveCount(0, { timeout: 15_000 })
  return backend
}

test('unlocks with the PIN after a reload and opens the same data', async ({ page }) => {
  const backend = await signInAndSetPin(page)
  const [secret] = backend.pinDevices.values()
  const saved = await page.evaluate(() => JSON.stringify(localStorage))
  expect(saved).toContain('uangku.pin-unlock')
  expect(saved).not.toContain(secret)

  await page.goto('/wallets')
  const pin = page.getByRole('textbox', { name: 'PIN' })
  await expect(pin).toBeFocused()
  await pin.fill('000000')
  await expect(page.getByRole('alert')).toHaveText("That PIN isn't right. You have 4 tries left.")
  await pin.fill(PIN)

  await expect(page).toHaveURL((url) => url.pathname === '/wallets')
  await expect(page.getByRole('link', { name: /^Bank Jago Rp/ })).toBeVisible()
  expect(backend.logins).toBe(1)
})

test('asks for the password after five wrong PINs, then offers the PIN again', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const backend = await signInAndSetPin(page)
  await page.reload()
  const pin = page.getByRole('textbox', { name: 'PIN' })
  for (const left of [4, 3, 2, 1]) {
    await pin.fill('000000')
    await expect(page.getByRole('alert')).toContainText(`${left} tr`)
  }
  await pin.fill('000000')
  await expect(page.getByRole('alert')).toContainText('Too many wrong PINs')
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await expect(pin).toHaveCount(0)

  await unlock(page, { secretKey: false })
  const offer = page.getByRole('dialog', { name: 'Unlock with your PIN' })
  await offer.getByRole('textbox', { name: 'PIN' }).fill(PIN)
  await offer.getByRole('button', { name: 'Use PIN' }).click()
  await expect(offer).toHaveCount(0, { timeout: 15_000 })
  expect(backend.pinDevices.size).toBe(1)

  await page.reload()
  await expect(pin).toBeVisible()
})

test('signing out ends unlocking with the PIN', async ({ page }) => {
  const backend = await signInAndSetPin(page)
  await page.reload()

  await page.getByRole('button', { name: 'Not you? Sign out' }).click()

  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible()
  expect(backend.pinDevices.size).toBe(0)
  expect(await page.evaluate(() => localStorage.getItem('uangku.pin-unlock'))).toBeNull()
})

test.describe('on a device that also unlocks without a connection', () => {
  // Only the built app has a service worker, and Playwright only emulates offline reloads in Chromium.
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(
    ({ browserName }) => !process.env.CI || browserName !== 'chromium',
    'Needs the preview server and Chromium.',
  )
  test.use({ serviceWorkers: 'allow' })

  test('takes the password without a connection and the PIN with one', async ({
    page,
    context,
  }) => {
    await page.addInitScript(() => localStorage.setItem('uangku.offline-preview', 'true'))
    const backend = await signInAndSetPin(page)
    const unreachable = (route: Route) => route.abort('internetdisconnected')
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
    const pin = page.getByRole('textbox', { name: 'PIN' })
    const greeting = page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ })

    // The connection goes while the PIN is asked for: the password still unlocks.
    await page.reload()
    await expect(pin).toBeVisible()
    await page.route('**/api/**', unreachable)
    await context.setOffline(true)
    await pin.fill(PIN)
    await expect(page.getByRole('alert')).toBeVisible()
    await page.getByRole('button', { name: 'Use password instead' }).click()
    await unlock(page, { secretKey: false })
    await expect(greeting).toBeVisible()

    // Opened without one: only the password.
    await page.reload()
    await expect(page.getByText('unlock Orata on this device without a connection')).toBeVisible()
    await expect(pin).toHaveCount(0)

    // Back online the PIN is there without a reload, and unlocks.
    await page.unroute('**/api/**', unreachable)
    await context.setOffline(false)
    await expect(pin).toBeVisible()
    await pin.fill(PIN)
    await expect(greeting).toBeVisible()
    expect(backend.logins).toBe(1)
  })
})
