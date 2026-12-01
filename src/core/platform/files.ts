/** How long a blob's URL stays valid: long enough for a download or a new tab to read it. */
const URL_LIFETIME_MS = 60_000

function temporaryUrl(blob: Blob) {
  const url = URL.createObjectURL(blob)
  setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME_MS)
  return url
}

/** Hands the user a file the page made, saved by the browser under `name`. Nothing is uploaded. */
export function downloadFile(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = temporaryUrl(blob)
  link.download = name
  link.click()
}

/**
 * Opens a file the page made in a new tab. Returns false when the browser blocked the tab: call it
 * right from the click that asked for it.
 */
export function openFile(blob: Blob): boolean {
  return window.open(temporaryUrl(blob), '_blank') !== null
}
