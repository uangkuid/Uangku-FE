import {
  ACCOUNT,
  accountKeys,
  mockBackend,
  setAccountSecretKey,
  signIn,
  unlock,
} from './support/mockApi'
import { test, expect } from './support/test'

// It follows the time of day.
const greeting = /^Good (morning|afternoon|evening), Orata$/

test('sends a signed-out visitor to login, then back to the page they opened', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/wallets')
  await expect(page).toHaveURL((url) => url.pathname === '/login')

  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page)

  await expect(page).toHaveURL((url) => url.pathname === '/wallets')
})

test('signs in to the home page with the real key derivation', async ({ page }) => {
  await signIn(page, '/')

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(greeting)
  await expect(page.getByLabel(`Account, ${ACCOUNT.name}`)).toBeVisible()
})

// Keys made before the product was called Orata keep opening the same data.
test('signs in with a Secret Key that starts with UANGKU-', async ({ page }) => {
  const secretKey = 'UANGKU-ABC123-DEF456-GH789-JK012-MN345'
  setAccountSecretKey(secretKey)
  try {
    await signIn(page, '/wallets')

    await expect(page.getByRole('link', { name: /^Bank Jago Rp/ })).toBeVisible()
    expect((await accountKeys()).secretKey).toBe(secretKey)
  } finally {
    setAccountSecretKey(null)
  }
})

test('explains a wrong password and stays on login', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByPlaceholder('Enter your password').fill('wrong-password')
  await page
    .getByRole('textbox', { name: 'Secret Key' })
    .fill('UANGKU-ABC123-DEF456-GH789-JK012-MN345')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()

  await expect(page.getByRole('alert')).toHaveText('Email, password or Secret Key is incorrect.')
  await expect(page).toHaveURL((url) => url.pathname === '/login')
})

test('keeps the session on reload but locks the data until the password is entered', async ({
  page,
}) => {
  await signIn(page, '/report')

  await page.reload()

  await expect(page).toHaveURL((url) => url.pathname === '/login')
  await expect(page.getByRole('heading', { name: 'Unlock your data' })).toBeVisible()
  await expect(page.getByText(ACCOUNT.email)).toBeVisible()
  await unlock(page)
  await expect(page).toHaveURL((url) => url.pathname === '/report')
})

test('only asks for the password when the Secret Key is saved on this device', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page, { remember: true })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(greeting)
  // Only ciphertext is stored: the AES key stays in IndexedDB as a non-extractable CryptoKey.
  const { secretKey } = await accountKeys()
  const saved = await page.evaluate(() => JSON.stringify(localStorage))
  expect(saved).toContain('A256GCM')
  expect(saved).not.toContain(secretKey)

  await page.reload()

  await expect(page.getByText('Secret Key saved on this device')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Secret Key' })).toHaveCount(0)
  await unlock(page, { secretKey: false })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(greeting)
})

test('signs out from the locked screen to use another account', async ({ page }) => {
  const backend = await signIn(page, '/')
  await page.reload()

  await page.getByRole('button', { name: 'Not you? Sign out' }).click()

  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible()
  expect(backend.hasSession).toBe(false)
  await page.getByRole('button', { name: 'Use another account' }).click()
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue('')
})

test('remembers the account on the device until it is removed', async ({ page }) => {
  await signIn(page, '/')
  await page.reload()
  await page.getByRole('button', { name: 'Not you? Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible()
  await page.reload()

  // No email to type, and only a masked one to read.
  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible()
  await expect(page.getByText(ACCOUNT.name)).toBeVisible()
  await expect(page.getByText(ACCOUNT.email)).toBeHidden()
  await unlock(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(greeting)

  await page.reload()
  await page.getByRole('button', { name: 'Not you? Sign out' }).click()
  const remove = page.getByRole('button', { name: 'Remove account' })
  await remove.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('alertdialog')).toBeHidden()
  await expect(remove).toBeFocused()

  await remove.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()

  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue('')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Welcome Back to Orata' })).toBeVisible()
})
