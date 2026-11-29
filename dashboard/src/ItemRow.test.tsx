import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { isWebUrl, ItemRow } from './ItemRow'

afterEach(cleanup)

const item = { id: 'a', title: 'A title', platform: 'YOUTUBE', sourceUrl: 'https://example.test/a', capturedAt: '2026-11-08T12:00:00Z' }

test('R-6, R-14: the link opens in a new tab with noopener noreferrer; Delete only when onDelete is given', () => {
  const { rerender } = render(<ul><ItemRow item={item} titleLevel="h3" /></ul>)
  const link = screen.getByRole('link', { name: 'Open source' })
  expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  expect(link.getAttribute('target')).toBe('_blank')
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.getByRole('heading', { level: 3, name: 'A title' })).toBeTruthy()

  const onDelete = vi.fn()
  rerender(<ul><ItemRow item={item} titleLevel="h2" onDelete={onDelete} /></ul>)
  screen.getByRole('button', { name: 'Delete A title' }).click()
  expect(onDelete).toHaveBeenCalledWith(item)
})

test('R-14: only http and https URLs make a link', () => {
  expect(isWebUrl('https://a.test')).toBe(true)
  expect(isWebUrl('http://a.test')).toBe(true)
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'not a url', '']) expect(isWebUrl(bad)).toBe(false)
  render(<ul><ItemRow item={{ ...item, sourceUrl: 'javascript:alert(1)' }} titleLevel="h2" /></ul>)
  expect(screen.queryByRole('link')).toBeNull()
})
