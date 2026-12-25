/**
 * The day of the month the user is paid, 1 to 31, as the account has it: `unreadable` when what the
 * server holds does not open with this account's keys.
 */
export type IncomeDay = { state: 'unset' } | { state: 'set'; day: number } | { state: 'unreadable' }
