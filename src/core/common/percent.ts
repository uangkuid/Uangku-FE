/** `12.4` → `12%`. A small share still shows as something. */
export function formatPercent(percent: number) {
  return percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`
}
