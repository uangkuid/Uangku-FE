import type { CsvCell, ReportFile } from './reportFile'

/**
 * What a spreadsheet splits a file at: where numbers have a decimal comma, as in Indonesia, Excel
 * expects semicolons.
 */
function localSeparator() {
  const decimal = new Intl.NumberFormat()
    .formatToParts(1.5)
    .find(({ type }) => type === 'decimal')?.value
  return decimal === ',' ? ';' : ','
}

function cellText(cell: CsvCell, separator: string) {
  if (typeof cell === 'number') return String(cell)
  // A name or note that starts like a formula would be run as one: the quote keeps it text.
  const safe = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell
  return /["\r\n]/.test(safe) || safe.includes(separator) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function csvText(rows: CsvCell[][], separator = localSeparator()) {
  return rows
    .map((row) => row.map((cell) => cellText(cell, separator)).join(separator))
    .map((row) => `${row}\r\n`)
    .join('')
}

/** With a byte order mark, without which Excel does not read it as UTF-8. */
export function reportCsv({ csv }: Pick<ReportFile, 'csv'>): Blob {
  return new Blob([`\uFEFF${csvText(csv)}`], { type: 'text/csv;charset=utf-8' })
}
