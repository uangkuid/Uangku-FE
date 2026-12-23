import { ApiError } from './ApiError'
import type { Envelope } from './http'

/** Every list of the API has pages of this size (`docs/api-contract.md` §1.3). */
export const PAGE_SIZE = 10

/**
 * Reads every page of a list, for the short ones the app shows whole (categories, wallets, members).
 *
 * The number of pages comes from `total_data`, because some endpoints report a wrong `total_page`
 * (§7). The backend does not always order its lists, so an item can show up on two pages (it is kept
 * once) in place of one that then shows up on none. A list with fewer items than `total_data` fails,
 * so that it is read again rather than shown with a hole.
 */
export async function fetchAllPages<Item extends { id: string }>(
  fetchPage: (page: number) => Promise<Envelope<Item[]>>,
  /** For an endpoint that was asked for pages of another size. */
  pageSize = PAGE_SIZE,
): Promise<Item[]> {
  const first = await fetchPage(1)
  const total = first.meta?.total_data ?? 0
  const pages = Math.ceil(total / pageSize)
  const rest = await Promise.all(
    Array.from({ length: Math.max(pages - 1, 0) }, (_, index) => fetchPage(index + 2)),
  )
  const items = new Map<string, Item>()
  for (const item of [first, ...rest].flatMap((page) => page.data)) {
    if (!items.has(item.id)) items.set(item.id, item)
  }
  if (items.size < total) throw new ApiError(500, 'Incomplete list')
  return [...items.values()]
}
