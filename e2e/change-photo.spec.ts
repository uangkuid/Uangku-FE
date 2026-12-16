import { AVATAR_URL, signIn } from './support/mockApi'
import { test, expect, type Page } from './support/test'

/** A real 1x1 PNG, which the browser can decode. */
const PHOTO = {
  name: 'me.png',
  mimeType: 'image/png',
  buffer: Buffer.from(AVATAR_URL.split(',')[1]!, 'base64'),
}

/**
 * Reads the files the app hands to `fetch`, in the page: Playwright's WebKit leaves a file's bytes out
 * of `postDataBuffer()`, so the request alone cannot tell a whole picture from an empty one.
 */
async function recordUploads(page: Page) {
  const uploads: { type: string; size: number; start: number[] }[] = []
  await page.exposeFunction('recordUpload', (upload: (typeof uploads)[number]) => {
    uploads.push(upload)
  })
  await page.addInitScript(() => {
    const { fetch } = window
    const { recordUpload } = window as unknown as { recordUpload(upload: object): Promise<void> }
    window.fetch = async (input, init) => {
      if (init?.body instanceof FormData) {
        for (const value of init.body.values()) {
          if (!(value instanceof File)) continue
          const bytes = new Uint8Array(await value.arrayBuffer())
          const start = Array.from(bytes.subarray(0, 3))
          await recordUpload({ type: value.type, size: bytes.length, start })
        }
      }
      return fetch(input, init)
    }
  })
  return uploads
}

test('changes the profile photo from My Account', async ({ page }) => {
  const uploads = await recordUploads(page)
  const backend = await signIn(page, '/')
  await page.getByRole('button', { name: /^Account,/ }).click()
  const account = page.getByRole('dialog', { name: 'My Account' })
  await expect(account.locator('img')).toHaveCount(0)

  await account.locator('input[type="file"]').setInputFiles(PHOTO)
  const crop = page.getByRole('dialog', { name: 'Change photo' })
  await expect(crop).toBeVisible()
  await expect(crop.getByRole('img', { name: /^Photo preview/ })).toBeVisible()

  await crop.getByRole('button', { name: 'Save' }).click()

  // The crop sheet closes and the new picture shows in the sheet and in the header's account button.
  await expect(crop).toHaveCount(0)
  await expect(account.locator('img')).toHaveAttribute('src', AVATAR_URL)
  await expect(page.getByRole('button', { name: /^Account,/ }).locator('img')).toHaveAttribute(
    'src',
    AVATAR_URL,
  )

  // One multipart request carrying the 512 px JPEG made from the crop.
  expect(backend.avatarUploads).toHaveLength(1)
  expect(backend.avatarUploads[0]!.contentType).toMatch(/^multipart\/form-data; boundary=/)
  expect(uploads).toHaveLength(1)
  expect(uploads[0]).toMatchObject({ type: 'image/jpeg', start: [0xff, 0xd8, 0xff] })
  expect(uploads[0]!.size).toBeGreaterThan(1000)
})

test('refuses a file that is not a picture, without opening the crop', async ({ page }) => {
  const backend = await signIn(page, '/')
  await page.getByRole('button', { name: /^Account,/ }).click()
  const account = page.getByRole('dialog', { name: 'My Account' })

  await account
    .locator('input[type="file"]')
    .setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })

  await expect(account.getByRole('alert')).toContainText('JPEG, PNG or GIF')
  await expect(page.getByRole('dialog', { name: 'Change photo' })).toHaveCount(0)
  expect(backend.avatarUploads).toHaveLength(0)
})
