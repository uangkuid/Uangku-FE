/**
 * A request that failed: a non-2xx answer, an envelope whose `status` is 400 or more, or no answer at
 * all (`status` 0). Like Retrofit's `HttpException`, but network failures land here too.
 */
export class ApiError extends Error {
  constructor(
    /** The effective HTTP status: 0 when the server could not be reached. */
    readonly status: number,
    /** The server's message. It is not UI copy: map the error to your own text. */
    message: string,
    /** Field errors on a 400 validation failure (`{ field: ['message'] }`), otherwise mostly null. */
    readonly data: unknown = null,
    /** Seconds to wait, from `Retry-After` on a 429. */
    readonly retryAfter: number | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
  }

  get isNetworkError() {
    return this.status === 0
  }
}
