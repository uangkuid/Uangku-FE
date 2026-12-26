import process from 'node:process'
import { mockBackend, signIn } from './support/mockApi'
import { expect, test, type Page } from './support/test'

// Only the built app has a service worker.
// eslint-disable-next-line playwright/no-skipped-test
test.skip(!process.env.CI, 'Run with CI=1, against the preview server.')

test.use({ serviceWorkers: 'allow' })

/** Until the app's files are on the device. */
async function installed(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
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
