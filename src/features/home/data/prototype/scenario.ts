/**
 * Prototype only: the account states the design draws for Home (`Home — New account`,
 * `Home — No family`, `Home — Family key required`). There is no API that says which one a user is
 * in, so `/?scenario=new-account` (or `no-family`, `family-key`) picks one; anything else is the
 * dashboard. Remove it when Home reads the account.
 */
export type HomeScenario = 'dashboard' | 'new-account' | 'no-family' | 'family-key'

const SCENARIOS: HomeScenario[] = ['new-account', 'no-family', 'family-key']

export function homeScenario(value: unknown): HomeScenario {
  const given = Array.isArray(value) ? value[0] : value
  return SCENARIOS.find((scenario) => scenario === given) ?? 'dashboard'
}
