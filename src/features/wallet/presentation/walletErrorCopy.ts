import { ApiError } from '@/core/network/ApiError'

/** What the user reads when a wallet change fails: our own words, never the server's message. */
export function walletErrorCopy(error: unknown, whatFailed: string): string {
  if (error instanceof ApiError) {
    if (error.isNetworkError) return `Couldn’t ${whatFailed}. Check your connection and try again.`
    if (error.status === 403) return `You can’t ${whatFailed}.`
    if (error.status === 423) {
      return `Your family’s keys are being changed. Try again in a few minutes.`
    }
    if (error.status === 429) return `Too many tries. Wait a moment, then try again.`
  }
  return `Couldn’t ${whatFailed}. Try again.`
}
