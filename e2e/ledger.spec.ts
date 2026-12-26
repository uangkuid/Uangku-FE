import { signIn } from './support/mockApi'
import { test, expect } from './support/test'

test('reads the general ledger from the report panel', async ({ page }) => {
  await signIn(page, '/report')
  const panel = page.getByRole('navigation', { name: 'Report' })
  await panel.getByRole('link', { name: 'General ledger' }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/report/ledger')

  await page
    .getByRole('navigation', { name: 'Accounts' })
    .getByRole('link', { name: /Food/ })
    .click()
  const food = page.getByRole('region', { name: 'Food' })
  await expect(food).toContainText('Rp 45.000')
  await food.getByRole('button', { name: /Warteg/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Warteg')
  // Back closes the details, and leaves the ledger where it was.
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(food).toBeVisible()

  await page.getByRole('radio', { name: 'Journal' }).click()
  await expect(page.getByRole('region', { name: 'Journal' })).toContainText('Total · 3 entries')

  const report = page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: 'Report' })
  await report.click()
  await expect(report).toHaveAttribute('aria-expanded', 'false')
  // It slides shut, out of the page's way.
  await expect.poll(() => panel.evaluate((nav) => nav.parentElement!.clientWidth)).toBe(0)
})

test('goes from a statement to an account and back, in the same period', async ({ page }) => {
  await signIn(page, '/report/trial-balance')
  const panel = page.getByRole('navigation', { name: 'Report' })
  const heading = page.getByRole('heading', { level: 1 })
  await expect(page.getByRole('region', { name: 'Trial balance' })).toContainText('Rp 3.045.000')

  await page.getByRole('radio', { name: 'Yearly' }).click()
  await expect(page).toHaveURL(/period=yearly/)
  await page.getByRole('link', { name: /^Food/ }).click()
  await expect(page.getByRole('region', { name: 'Food' })).toContainText('Rp 45.000')
  await page.goBack()
  await expect(heading).toHaveText('Trial balance')
  await expect(page.getByRole('radio', { name: 'Yearly' })).toBeChecked()

  await panel.getByRole('link', { name: 'Balance sheet' }).click()
  await expect(page).toHaveURL(/balance-sheet\?period=yearly/)
  for (const side of ['Assets', 'Equity']) {
    await expect(page.getByRole('region', { name: side })).toContainText('Rp 2.455.000')
  }
  await page.getByRole('link', { name: /^Net profit/ }).click()
  await expect(heading).toHaveText('Profit and loss')
  await expect(page.getByRole('region', { name: 'Expense' })).toContainText('Rp 45.000')
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('opens the ledger from the drawer, and an account on its own', async ({ page }) => {
    await signIn(page, '/report')
    await page.getByRole('button', { name: 'Report menu' }).click()
    const drawer = page.getByRole('dialog', { name: 'Report' })
    await drawer.getByRole('link', { name: 'General ledger' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('General ledger')
    await expect(drawer).toHaveCount(0)

    await page.getByRole('link', { name: /Cash/ }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cash')
    await page.getByRole('link', { name: 'Back to accounts' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('General ledger')
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false)
  })

  for (const report of ['trial-balance', 'profit-and-loss', 'balance-sheet']) {
    test(`fits the ${report}`, async ({ page }) => {
      await signIn(page, `/report/${report}`)
      await expect(page.getByRole('link', { name: /^(Cash|Food)/ }).first()).toBeVisible()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      ).toBe(false)
    })
  }
})
