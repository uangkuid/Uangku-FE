import { test, expect } from './support/test'
import { CASH_ID, JAGO_ID, signIn } from './support/mockApi'

test('lists the wallets from the backend, opened on the device', async ({ page }) => {
  await signIn(page, '/wallets')

  const cards = page.getByRole('main').getByRole('listitem').getByRole('link')
  // Oldest first: the backend lists them in no fixed order.
  await expect(cards).toHaveText([/Cash.*Rp 1\.250\.000/, /Bank Jago.*Rp 500\.000/])
  await expect(page.getByRole('main')).toContainText('2 wallets')
  await expect(page.getByRole('region', { name: 'Total balance' })).toContainText('Rp 1.750.000')

  await cards.filter({ hasText: 'Cash' }).click()
  await expect(page).toHaveURL((url) => url.pathname === `/wallets/${CASH_ID}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cash')
})

test("shows the backend's wallets on home and in the new transaction form", async ({ page }) => {
  await signIn(page, '/')

  await expect(page.getByTestId('total-balance')).toHaveText('Rp 1.750.000')
  await expect(page.getByRole('link', { name: 'All 2 wallets' })).toBeVisible()
  // The card's tile, not the recent transaction paid from that wallet.
  await page.getByRole('link', { name: /^Bank Jago Rp/ }).click()
  await expect(page).toHaveURL((url) => url.pathname === `/wallets/${JAGO_ID}`)

  await page.getByRole('button', { name: 'New transaction' }).click()
  const wallet = page
    .getByRole('dialog', { name: 'New transaction' })
    .getByRole('group', { name: 'Wallet', exact: true })
  await expect(wallet.getByRole('button')).toHaveText(['Cash', 'Bank Jago'])
  // It starts with the wallet on screen; away from it, with the oldest.
  await expect(wallet.getByRole('button', { name: 'Bank Jago' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.keyboard.press('Escape')
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Home', exact: true })
    .click()
  await page.getByRole('button', { name: 'New transaction' }).click()
  await expect(wallet.getByRole('button', { name: 'Cash' })).toHaveAttribute('aria-pressed', 'true')
})

test('asks to delete an empty wallet once it is asleep, and takes it back on wake', async ({
  page,
}) => {
  await signIn(page, `/wallets/${JAGO_ID}`)
  await page.getByRole('button', { name: 'Edit wallet' }).click()
  const sheet = page.getByRole('dialog', { name: 'Edit Wallet' })
  await sheet.getByRole('button', { name: 'Put to sleep' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Put to sleep' }).click()

  await sheet.getByRole('button', { name: 'Delete wallet' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Delete wallet?' })
  await expect(confirm).toContainText('This can’t be undone.')
  await confirm.getByRole('button', { name: 'Delete wallet' }).click()

  await expect(sheet.getByText('Requested', { exact: true })).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Delete wallet' })).toHaveCount(0)

  await sheet.getByRole('button', { name: 'Wake up' }).click()
  const wake = page.getByRole('alertdialog', { name: 'Wake up wallet?' })
  await expect(wake).toContainText('Your request to delete it is cancelled.')
  await wake.getByRole('button', { name: 'Wake up' }).click()
  await expect(sheet.getByRole('button', { name: 'Put to sleep' })).toBeVisible()
  await expect(sheet.getByText('Requested', { exact: true })).toHaveCount(0)
  // Undo could not restore the cancelled request.
  await expect(sheet.getByRole('button', { name: 'Undo' })).toHaveCount(0)
})

test('offers to try again when the wallets cannot be read', async ({ page }) => {
  let failing = true
  await signIn(page, '/wallets', {
    prepare: () =>
      page.route('**/api/wallet?*', (route) =>
        failing
          ? route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
          : route.fallback(),
      ),
  })

  await expect(page.getByRole('alert')).toHaveText("Couldn't load your wallets")
  failing = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('link', { name: /Bank Jago/ })).toBeVisible()
})

test("shows a wallet's own transactions, and all of them on the transactions screen", async ({
  page,
}) => {
  await signIn(page, `/wallets/${CASH_ID}`)

  const balance = page.getByRole('region', { name: 'Balance' })
  await expect(balance).toContainText('+Rp 2.500.000')
  await expect(balance).toContainText('−Rp 545.000')
  const last = page.getByRole('region', { name: 'Last Transactions' })
  await expect(last.getByRole('listitem')).toHaveCount(3)

  await last.getByRole('button', { name: /Warteg/ }).click()
  await expect(page.getByRole('dialog')).toContainText('45.000')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await last.getByRole('link', { name: 'See all' }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/transactions')
  await expect(page.getByText('Filtered · 3 transactions')).toBeVisible()
})
