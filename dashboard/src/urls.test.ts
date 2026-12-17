import { expect, test } from 'vitest'
import { isWebUrl } from './urls'

test('BAC-61 R-14: only http and https URLs make a link', () => {
  expect(isWebUrl('https://a.test')).toBe(true)
  expect(isWebUrl('http://a.test')).toBe(true)
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'not a url', '', 'ftp://a.test']) expect(isWebUrl(bad)).toBe(false)
})
