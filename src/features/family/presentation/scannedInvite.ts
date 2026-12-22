import type { InvitePreview } from '../domain/model/familyInvites'

/**
 * The invitation that was just scanned, between the camera and the confirmation, in memory only. The
 * QR text carries the sealed Family Secret Key and the current code, so it stays outside Pinia like
 * `familySecrets`: never log it, store it or put it in a URL.
 */
export const scannedInvite: {
  qrFrame: string
  preview: InvitePreview | null
  clear(): void
} = {
  qrFrame: '',
  preview: null,

  clear() {
    this.qrFrame = ''
    this.preview = null
  },
}
