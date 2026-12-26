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
})
