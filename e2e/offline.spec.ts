import process from 'node:process'
import { ACCOUNT, accountKeys, mockBackend, signIn, unlock } from './support/mockApi'
import { expect, test, type Page } from './support/test'

// Only the built app has a service worker.
// eslint-disable-next-line playwright/no-skipped-test
test.skip(!process.env.CI, 'Run with CI=1, against the preview server.')

test.use({ serviceWorkers: 'allow' })

/** Until the app's files are on the device. */
async function installed(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
}

/** The names of what the device keeps of the user's data; the empty one is its key. */
function savedCopies(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const opening = indexedDB.open('uangku-offline')
        opening.onerror = () => reject(opening.error)
        opening.onsuccess = () => {
          const database = opening.result
          const keys = database.transaction('copies').objectStore('copies').getAllKeys()
          keys.onsuccess = () => {
            database.close()
            resolve((keys.result as [string, string][]).map(([, name]) => name))
          }
        }
      }),
  )
}

test('opens without a connection once it was opened with one', async ({
  page,
  context,
  browserName,
}) => {
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(browserName !== 'chromium', 'Playwright only emulates offline reloads in Chromium.')
  await mockBackend(page)
  await page.goto('/login')
  await installed(page)

  await page.unroute('**/api/**')
  await context.setOffline(true)
  await page.goto('/wallets')

  await expect(page.getByRole('heading', { name: 'Welcome Back to Orata' })).toBeVisible()
  await expect(page.getByText("You're offline.")).toBeVisible()
  // Its own fonts came along.
  const fonts = await page.evaluate(async () => {
    const faces = await document.fonts.load('500 16px Poppins')
    return faces.map((face) => face.status)
  })
  expect(fonts).toContain('loaded')
  expect(fonts).not.toContain('error')

  // The worker leaves the API alone, also its root.
  const apiPage = await context.newPage()
  await expect(apiPage.goto('/api?check=1')).rejects.toThrow('ERR_INTERNET_DISCONNECTED')
  await apiPage.close()

  await context.setOffline(false)
  await expect(page.getByText("You're offline.")).toBeHidden()
})

test('keeps nothing the backend sent among the app files', async ({ page }) => {
  await signIn(page, '/')
  await installed(page)

  const urls = await page.evaluate(async () => {
    const names = await caches.keys()
    const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()))
    return requests.flat().map((request) => new URL(request.url).pathname)
  })

  expect(urls).toContain('/index.html')
  expect(urls.filter((path) => path.startsWith('/api'))).toEqual([])
})

test('unlocks without a connection, until the server ends the session', async ({
  page,
  context,
  browserName,
}) => {
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(browserName !== 'chromium', 'Playwright only emulates offline reloads in Chromium.')
  // Offline mode is off in a build without `VITE_OFFLINE_MODE`.
  await page.addInitScript(() => localStorage.setItem('uangku.offline-preview', 'true'))
  await mockBackend(page)
  await page.goto('/design-system')
  await installed(page)
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page)
  const greeting = page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ })
  await expect(greeting).toBeVisible()
  await expect(page.getByText('Warteg')).toBeVisible()
  const year = new Date().getFullYear()
  await expect
    .poll(() => savedCopies(page))
    .toEqual(
      expect.arrayContaining(['wallets', `transactions:${year}`, 'categories', 'income-day']),
    )

  await page.unroute('**/api/**')
  await context.setOffline(true)
  await page.reload()

  await expect(page.getByText('unlock Orata on this device without a connection')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue(ACCOUNT.email)
  await page.getByPlaceholder('Enter your password').fill('wrong-password')
  await page.getByRole('textbox', { name: 'Secret Key' }).fill((await accountKeys()).secretKey)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('Password or Secret Key is incorrect.')

  await unlock(page)
  await expect(greeting).toBeVisible()
  await expect(page.getByLabel(`Account, ${ACCOUNT.name}`)).toBeVisible()

  // What it showed last time is still there, and says from when it is.
  await expect(page.getByText(/Showing what this device saved today at \d\d:\d\d/)).toBeVisible()
  await expect(page.getByText('Rp 1.750.000').first()).toBeVisible()
  await expect(page.getByText('Warteg')).toBeVisible()
  await page.getByRole('link', { name: 'Transactions', exact: true }).click()
  await expect(page).toHaveURL(/\/transactions$/)
  await expect(page.getByText(/ · 3 transactions$/)).toBeVisible()
  await expect(page.getByText('December salary')).toBeVisible()
  await page.getByRole('link', { name: 'Wallet', exact: true }).click()
  await page.getByText('Bank Jago').first().click()
  await expect(page).toHaveURL(/\/wallets\/2222/)
  await expect(page.getByText('Rp 500.000').first()).toBeVisible()
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await expect(greeting).toBeVisible()

  // Back online with the session still alive: the app stays unlocked.
  const backend = await mockBackend(page)
  backend.hasSession = true
  const refreshed = page.waitForResponse('**/api/auth/refresh-token')
  await context.setOffline(false)
  await refreshed
  await expect(page.getByText("You're offline.")).toBeHidden()
  await expect(greeting).toBeVisible()
  await expect(page.getByText('Showing what this device saved')).toBeHidden()

  // Once the server says the session is over, a password is not enough without it.
  backend.hasSession = false
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Welcome Back to Orata' })).toBeVisible()
  // Nor does this device keep anything of theirs.
  await expect.poll(() => savedCopies(page)).toEqual([])
  await page.unroute('**/api/**')
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Welcome Back to Orata' })).toBeVisible()
})

test('asks for the Secret Key too without a connection, where it is not remembered', async ({
  page,
  context,
  browserName,
}) => {
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(browserName !== 'chromium', 'Playwright only emulates offline reloads in Chromium.')
  await page.addInitScript(() => localStorage.setItem('uangku.offline-preview', 'true'))
  await signIn(page, '/')
  await installed(page)
  await expect(page.getByText('Warteg')).toBeVisible()
  const year = new Date().getFullYear()
  await expect
    .poll(() => savedCopies(page))
    .toEqual(expect.arrayContaining(['wallets', `transactions:${year}`, 'categories']))

  await page.unroute('**/api/**')
  await context.setOffline(true)
  await page.reload()
  await page.getByPlaceholder('Enter your password').fill(ACCOUNT.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Secret key is required')).toBeVisible()

  await unlock(page)
  await expect(page.getByText('Warteg')).toBeVisible()
})

test('asks once about a Secret Key saved before offline mode, and keeps to the answer', async ({
  page,
  context,
  browserName,
}) => {
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(browserName !== 'chromium', 'Playwright only emulates offline reloads in Chromium.')
  await mockBackend(page)
  await page.goto('/design-system')
  await installed(page)
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page, { remember: true })
  await expect(page.getByText('Warteg')).toBeVisible()

  await page.evaluate(() => localStorage.setItem('uangku.offline-preview', 'true'))
  await page.reload()
  const question = page.getByRole('checkbox', { name: 'Also use it without a connection' })
  await expect(question).not.toBeChecked()
  await page.getByPlaceholder('Enter your password').fill(ACCOUNT.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Warteg')).toBeVisible()
  await expect.poll(() => savedCopies(page)).toEqual(expect.arrayContaining(['wallets']))

  await page.reload()
  await expect(page.getByText('Secret Key saved on this device')).toBeVisible()
  await expect(question).toBeHidden()

  await page.unroute('**/api/**')
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByText('is only used with a connection')).toBeVisible()
  await page.getByPlaceholder('Enter your password').fill(ACCOUNT.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Secret key is required')).toBeVisible()
  await unlock(page)
  await expect(page.getByTestId('total-balance')).toHaveText('Rp 1.750.000')
})

test('records without a connection, and saves it once when there is one', async ({
  page,
  context,
  browserName,
}) => {
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(browserName !== 'chromium', 'Playwright only emulates offline reloads in Chromium.')
  await page.addInitScript(() => localStorage.setItem('uangku.offline-preview', 'true'))
  await mockBackend(page)
  await page.goto('/design-system')
  await installed(page)
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page, { remember: true })
  const total = page.getByTestId('total-balance')
  await expect(total).toHaveText('Rp 1.750.000')
  await expect(page.getByText('Warteg')).toBeVisible()
  await expect.poll(() => savedCopies(page)).toEqual(expect.arrayContaining(['wallets']))

  await page.unroute('**/api/**')
  await context.setOffline(true)
  await expect(page.getByText("You're offline.")).toBeVisible()
  await page.getByRole('button', { name: 'New transaction' }).click()
  const sheet = page.getByRole('dialog', { name: 'New transaction' })
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('45000')
  await sheet.getByRole('radio', { name: 'Food' }).click()
  await sheet.getByRole('textbox', { name: 'Notes' }).fill('Bakso without signal')
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const row = page.getByRole('button', { name: /Bakso without signal/ })
  await expect(row).toContainText('Not synced')
  await expect(total).toHaveText('Rp 1.705.000')
  await expect(page.getByText('Includes 1 not synced')).toBeVisible()

  // It is kept on the device, sealed, and still there after a reload.
  await page.reload()
  await unlock(page, { secretKey: false })
  await expect(row).toContainText('Not synced')
  await expect(total).toHaveText('Rp 1.705.000')

  // The backend stores it, but the first answer is lost: it is not stored twice.
  const backend = await mockBackend(page)
  backend.hasSession = true
  backend.losesNextAnswer = true
  await context.setOffline(false)
  await expect.poll(() => backend.createdTransactions.length).toBe(1)
  await expect(row).toContainText('Not synced')
  // It asks again on its own once the backend answers.
  await expect.poll(() => backend.createdTransactions.length, { timeout: 20_000 }).toBe(2)
  await expect(row).not.toContainText('Not synced')
  await expect(row).toHaveCount(1)
  await expect(total).toHaveText('Rp 1.705.000')
  await expect(page.getByText(/not synced/i)).toHaveCount(0)
  expect(new Set(backend.createdTransactions.map((sent) => sent.transaction_id)).size).toBe(1)
  expect(JSON.stringify(backend.createdTransactions)).not.toContain('Bakso')

  // What the backend holds says the same.
  await page.reload()
  await unlock(page, { secretKey: false })
  await expect(total).toHaveText('Rp 1.705.000')
  await expect(row).toHaveCount(1)
})

test('records at once on a slow connection, and takes it back while it is sent', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('uangku.offline-preview', 'true'))
  const backend = await mockBackend(page)
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page, { remember: true })
  const total = page.getByTestId('total-balance')
  await expect(total).toHaveText('Rp 1.750.000')
  await expect(page.getByText('Warteg')).toBeVisible()

  // The backend takes its time: nothing is stored until the test lets it.
  let answer = () => {}
  await page.route('**/api/transaction', async (route) => {
    if (route.request().method() === 'POST') {
      await new Promise<void>((resolve) => (answer = resolve))
    }
    await route.fallback()
  })
  const record = async (notes: string) => {
    const sent = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/api/transaction'),
    )
    await page.getByRole('button', { name: 'New transaction' }).click()
    const sheet = page.getByRole('dialog', { name: 'New transaction' })
    await sheet.getByRole('textbox', { name: 'Amount' }).fill('45000')
    await sheet.getByRole('radio', { name: 'Food' }).click()
    await sheet.getByRole('textbox', { name: 'Notes' }).fill(notes)
    await sheet.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await sent
  }

  await record('Bakso on 2G')
  const row = page.getByRole('button', { name: /Bakso on 2G/ })
  await expect(row).toBeVisible()
  await expect(total).toHaveText('Rp 1.705.000')
  expect(backend.createdTransactions).toHaveLength(0)
  // It says so only once it takes long.
  await expect(row).toContainText('Not synced')
  answer()
  await expect(row).not.toContainText('Not synced')
  expect(backend.createdTransactions).toHaveLength(1)

  await record('Bakso by mistake')
  const mistake = page.getByRole('button', { name: /Bakso by mistake/ })
  await mistake.click()
  const details = page.getByRole('dialog', { name: 'Transaction Detail' })
  await details.getByRole('button', { name: 'Delete' }).click()
  await details.getByRole('button', { name: 'Delete' }).click()
  answer()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(mistake).toHaveCount(0)
  await expect(total).toHaveText('Rp 1.705.000')
  expect(backend.createdTransactions).toHaveLength(2)
})
