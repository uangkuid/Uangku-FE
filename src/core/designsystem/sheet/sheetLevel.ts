import type { InjectionKey } from 'vue'

/** How many sheets are under the ones rendered here. */
export const SHEET_LEVEL: InjectionKey<number> = Symbol('sheetLevel')

/**
 * The space above a phone's bottom sheet. Every stacked one starts at the same height, a step below
 * the first: as on iOS, only the sheet right under it shows.
 */
export function sheetTop(level: number): string {
  return level ? '64px' : '48px'
}
