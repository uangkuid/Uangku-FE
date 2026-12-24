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

test('offers to try again when the wallets cannot be read', async ({ page }) => {
  // The report screen reads no wallets, unlike home.
  await signIn(page, '/report')
  // Added after the fake backend, so it is asked first. A reload would lock the keys: move inside.
  let failing = true
  await page.route('**/api/wallet?*', (route) =>
    failing
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
      : route.fallback(),
  )
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Wallet', exact: true })
    .click()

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
