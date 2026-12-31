import type { Page } from '@playwright/test'
import { ACCOUNT, mockBackend, SIGN_UP_CODE, unlock } from './support/mockApi'
import { addAuthenticator } from './support/passkey'
import { expect, test } from './support/test'

// Making the account's keys at 600 000 rounds takes a while on a slow machine.
test.slow()

const title = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
const wallet = (page: Page) => page.getByRole('link', { name: /^Bank Jago Rp/ })

async function signInWithPassword(page: Page) {
  await page.goto('/wallets')
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page)
}

test('offers no passkey in a browser without them', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'PublicKeyCredential'))
  const backend = await mockBackend(page)
  backend.countsPasskeys = true

  await signInWithPassword(page)
  await expect(wallet(page)).toBeVisible()
})

test.describe('with an authenticator', () => {
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium has a virtual one.')

  test('adds the offered passkey, which then signs in', async ({ page }) => {
    const backend = await mockBackend(page)
    backend.countsPasskeys = true
    await addAuthenticator(page)
    await signInWithPassword(page)

    await expect(title(page, 'Add a passkey')).toBeVisible()
    await page.getByRole('button', { name: 'Add passkey' }).click()
    await page.getByRole('textbox', { name: /code/i }).fill(SIGN_UP_CODE)
    await page.getByRole('button', { name: 'Continue' }).click()
    // Some give what opens the data as they are made, others only once they are used.
    const usePasskey = page.getByRole('button', { name: 'Use passkey' })
    await expect(usePasskey.or(title(page, 'Passkey added'))).toBeVisible()
    // eslint-disable-next-line playwright/no-conditional-in-test
    if (await usePasskey.isVisible()) await usePasskey.click()
    await expect(title(page, 'Passkey added')).toBeVisible()
    expect(backend.passkeys.size).toBe(1)

    await page.getByRole('link', { name: 'Continue' }).click()
    await expect(wallet(page)).toBeVisible()

    backend.hasSession = false
    await page.goto('/wallets')
    await page.getByRole('button', { name: 'Sign in with passkey' }).click()
    await expect(wallet(page)).toBeVisible()
  })

  test('is not offered again after Not now', async ({ page }) => {
    const backend = await mockBackend(page)
    backend.countsPasskeys = true
    await signInWithPassword(page)
    await expect(title(page, 'Add a passkey')).toBeVisible()
    // A reload is no answer, and still leads on to where the user was going.
    await page.reload()
    await unlock(page)
    await page.getByRole('link', { name: 'Not now' }).click()
    await expect(wallet(page)).toBeVisible()

    // Neither by its address, nor after the next sign-in.
    backend.hasSession = false
    await page.goto('/wallets')
    // The account is remembered, so only the password and Secret Key are asked.
    await unlock(page)
    await expect(wallet(page)).toBeVisible()
    await expect(page).toHaveURL((url) => url.pathname === '/wallets')
  })
})
