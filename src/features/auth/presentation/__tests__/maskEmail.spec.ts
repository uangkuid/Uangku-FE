import { expect, it } from 'vitest'
import { maskEmail } from '../maskEmail'

it.each([
  ['orata@email.com', 'or•••@email.com'],
  ['ab@email.com', 'a•••@email.com'],
  ['a@email.com', 'a•••@email.com'],
  ['nonsense', 'nonsense'],
])('masks %s', (email, masked) => {
  expect(maskEmail(email)).toBe(masked)
})
