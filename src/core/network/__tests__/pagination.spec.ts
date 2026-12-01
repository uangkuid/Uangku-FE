import { describe, expect, it, vi } from 'vitest'
import type { Envelope } from '../http'
import { fetchAllPages } from '../pagination'

interface Item {
  id: string
}

type FetchPage = (page: number) => Promise<Envelope<Item[]>>

function page(ids: string[], totalData: number, current: number): Envelope<Item[]> {
  return {
    status: 200,
    message: 'OK',
    data: ids.map((id) => ({ id })),
    // Wrong on purpose, like `GET /categories`: the current page, not the number of pages.
    meta: { current_page: current, total_data: totalData, total_page: current },
  }
}

const numbered = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => String(from + index))

describe('fetchAllPages', () => {
  it('counts the pages from the number of items', async () => {
    const pages = [numbered(1, 10), numbered(11, 20), numbered(21, 25)]
    const fetchPage = vi.fn<FetchPage>(async (number) => page(pages[number - 1]!, 25, number))

    const items = await fetchAllPages(fetchPage)

    expect(items.map((item) => item.id)).toEqual(numbered(1, 25))
    expect(fetchPage.mock.calls.map(([number]) => number)).toEqual([1, 2, 3])
  })

  it('asks once for a list that fits one page, or is empty', async () => {
    const fetchPage = vi.fn<FetchPage>(async () => page([], 0, 1))

    expect(await fetchAllPages(fetchPage)).toEqual([])
    expect(fetchPage).toHaveBeenCalledTimes(1)
  })

  it('keeps one of an item that shows up on two pages', async () => {
    // An item added in front while reading pushes another one to the next page.
    const pages = [numbered(1, 10), ['10', '11']]
    const items = await fetchAllPages(async (number) => page(pages[number - 1]!, 11, number))

    expect(items.map((item) => item.id)).toEqual(numbered(1, 11))
  })

  it('fails when a repeated item leaves another one out', async () => {
    // Twelve items, but the second page repeats one of the first in place of the twelfth.
    const pages = [numbered(1, 10), ['10', '11']]
    const read = fetchAllPages(async (number) => page(pages[number - 1]!, 12, number))

    await expect(read).rejects.toThrow('Incomplete list')
  })

  it('fails when any page fails', async () => {
    const fetchPage = async (number: number) => {
      if (number === 2) throw new Error('offline')
      return page(numbered(1, 10), 20, number)
    }

    await expect(fetchAllPages(fetchPage)).rejects.toThrow('offline')
  })
})
