import { signIn } from './support/mockApi'
import { test, expect } from './support/test'

// A real RSA-4096 key pair takes a while, longer on slow runners.
test.describe.configure({ timeout: 90_000 })

test('creates a family, saves its kit and lands on the Family screen', async ({ page }) => {
  const backend = await signIn(page, '/family/create')

  await page.getByRole('textbox', { name: 'Name' }).fill('Oratakashi Family')
  await page.getByRole('button', { name: 'Create Family' }).click()
  await page.getByRole('link', { name: 'View Family Emergency Kit' }).click({ timeout: 60_000 })

  // The server got the sealed name and the wrapped keys, never the name or the Secret Key.
  const [sent] = backend.createdFamilies
  expect(sent).toMatchObject({ id: expect.any(String) })
  expect(String(sent!.name)).not.toContain('Oratakashi')
  expect(JSON.parse(String(sent!.name))).toMatchObject({ v: 3 })
  // The member's own name needs the whole family backend; its flow is tested against one in `familyFlow.spec.ts`.

  await expect(page.getByRole('heading', { name: 'Your Family Emergency Kit' })).toBeVisible()
  await page.getByRole('button', { name: 'Show Family Secret Key' }).click()
  const secretKey = await page.getByRole('textbox', { name: 'Your Family Secret Key' }).inputValue()
  expect(secretKey).toMatch(/^UANGKU-/)
  expect(JSON.stringify(sent)).not.toContain(secretKey)

  // The kit holds the user until they confirm it is stored.
  await page.getByRole('button', { name: 'Save Secret Key' }).click()
  await expect(page.getByText('Saved as Uangku-Family-Emergency-Kit.pdf.')).toBeVisible()
  // A download may never be kept, so the way on opens only when the user says it is stored.
  await expect(page.getByRole('button', { name: 'Go to Family' })).toBeDisabled()
  await page.getByRole('checkbox', { name: 'I stored my Family Secret Key somewhere safe' }).check()
  await page.getByRole('link', { name: 'Go to Family' }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/family')

  // The key is gone: the kit cannot be opened again.
  await page.goBack()
  await expect(page).toHaveURL((url) => url.pathname === '/family')
})
