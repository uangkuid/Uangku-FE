import type { Page } from '@playwright/test'
import { ACCOUNT, mockBackend, unlock } from './support/mockApi'
import { addAuthenticator, addPasskey } from './support/passkey'
import { expect, test } from './support/test'

// Making the account's keys at 600 000 rounds takes a while on a slow machine.
test.slow()

const greeting = (page: Page) =>
  page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ })
const passkeyButton = (page: Page) => page.getByRole('button', { name: 'Sign in with passkey' })

test('offers no passkey in a browser without them', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'PublicKeyCredential'))
  await mockBackend(page)
  await page.goto('/')

  await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible()
  await expect(passkeyButton(page)).toHaveCount(0)
})

test.describe('with an authenticator', () => {
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium has a virtual one.')

  test('signs in, then unlocks after a reload, and opens the data each time', async ({ page }) => {
    const backend = await mockBackend(page)
    await addAuthenticator(page)
    await page.goto('/')
    const { output } = await addPasskey(page, backend)
    expect(output).toHaveLength(32)
    const bodies: string[] = []
    page.on('request', (request) => bodies.push(request.postData() ?? ''))

    await passkeyButton(page).click()
    await expect(greeting(page)).toBeVisible()
    await page.goto('/wallets')
    await expect(page.getByText("You're still signed in. Use your passkey")).toBeVisible()
    await page.getByRole('button', { name: 'Unlock with passkey' }).click()

    await expect(page).toHaveURL((url) => url.pathname === '/wallets')
    await expect(page.getByRole('link', { name: /^Bank Jago Rp/ })).toBeVisible()
    expect(backend.logins).toBe(1)
    // What the passkey gave stays in the browser.
    const sent = bodies.filter((body) => body.includes('challenge_id'))
    expect(sent).toHaveLength(2)
    for (const body of sent) expect(body).toContain('"clientExtensionResults":{}')
    const base64 = Buffer.from(output!).toString('base64')
    expect(bodies.join()).not.toContain(base64.replace(/=+$/, ''))
    expect(bodies.join()).not.toContain(Buffer.from(output!).toString('base64url'))
  })

  test('takes the password when the passkey cannot open the data', async ({ page }) => {
    const backend = await mockBackend(page)
    await addAuthenticator(page, { prf: false })
    await page.goto('/')
    await addPasskey(page, backend)

    await passkeyButton(page).click()

    await expect(page.getByText("You're verified, but this passkey can't open")).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue(ACCOUNT.email)
    expect(backend.logins).toBe(0)
    await unlock(page)
    await expect(greeting(page)).toBeVisible()
  })

  test('explains a passkey that was removed, and one that was refused', async ({ page }) => {
    const backend = await mockBackend(page)
    const authenticator = await addAuthenticator(page)
    await page.goto('/')
    const { id } = await addPasskey(page, backend)

    backend.passkeys.delete(id)
    await passkeyButton(page).click()
    await expect(page.getByRole('alert')).toContainText('no longer works with Orata')

    // Last: the virtual authenticator refuses everything once its owner failed.
    await authenticator.setVerified(false)
    await passkeyButton(page).click()
    await expect(page.getByRole('alert')).toContainText("didn't finish")
    expect(backend.hasSession).toBe(false)
  })
})
