// BAC-61 R-14: no raw HTML is ever injected. Scans every source file except this one.
import { expect, test } from 'vitest'

const files = import.meta.glob('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

// Built from parts so this file doesn't contain the words it scans for.
const forbidden = ['dangerouslySet' + 'InnerHTML', 'inner' + 'HTML']

test('R-14: no file in dashboard/src uses raw HTML injection', () => {
  const names = Object.keys(files)
  expect(names.length).toBeGreaterThan(10)
  const offenders = names.filter((name) => forbidden.some((word) => files[name].includes(word)))
  expect(offenders).toEqual([])
})
