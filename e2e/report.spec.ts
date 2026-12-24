import { test, expect } from './support/test'
import { signIn } from './support/mockApi'

test("adds up this month's transactions, and opens those of a category", async ({ page }) => {
  await signIn(page, '/report')

  const main = page.getByRole('main')
  await expect(main).toContainText('+Rp 1.955.000')
  await expect(main).toContainText('78,2%')
  const biggest = page.getByRole('region', { name: 'Biggest expenses' })
  await expect(biggest.getByRole('listitem')).toHaveText([
    /Bitcoin.*Rp 500\.000/,
    /Warteg.*45\.000/,
  ])

  await page
    .getByRole('region', { name: 'Expense by category' })
    .getByRole('link', { name: /Food/ })
    .click()
  await expect(page).toHaveURL((url) => url.pathname === '/transactions')
  await expect(page.getByRole('heading', { name: 'Showing 1 transaction' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('Warteg')
})

test('moves to an earlier month and back', async ({ page }) => {
  await signIn(page, '/report')
  const next = page.getByRole('button', { name: 'Next month' })
  await expect(next).toBeDisabled()

  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.getByRole('region', { name: 'Expense by category' })).toContainText(
    'No expenses',
  )
  await next.click()
  await expect(page.getByRole('main')).toContainText('+Rp 1.955.000')
})
