import { describe, expect, it } from 'vitest'
import { csvText, reportCsv } from '../reportCsv'

describe('csvText', () => {
  it('quotes what would break a row, and keeps emoji', () => {
    expect(csvText([['Kopi, "susu"', 'baris\ndua', '🍜 Mie', -5000]], ',')).toBe(
      '"Kopi, ""susu""","baris\ndua",🍜 Mie,-5000\r\n',
    )
    expect(csvText([['a,b', 'c;d']], ';')).toBe('a,b;"c;d"\r\n')
  })

  it.each(['=1+1', '+62', '-diskon', '@home', '\tx'])(
    'keeps %j from running as a formula',
    (name) => {
      expect(csvText([[name]], ',')).toBe(`'${name}\r\n`)
    },
  )
})

it('starts with the mark that makes Excel read UTF-8', async () => {
  const blob = reportCsv({ csv: [['Group'], ['Wallets']] })
  const bytes = new Uint8Array(await blob.arrayBuffer())
  expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
  expect(blob.type).toContain('text/csv')
})
