import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Menu, type MenuEntry } from './Menu'

afterEach(cleanup)

function renderMenu(entries?: MenuEntry[]) {
  const onFirst = vi.fn()
  const onLast = vi.fn()
  render(
    <>
      <Menu
        label="More actions"
        trigger="⋯"
        header={<p>Header text</p>}
        entries={entries ?? [
          { kind: 'button', label: 'First', onSelect: onFirst },
          { kind: 'link', label: 'Middle', href: 'https://example.test/' },
          { kind: 'separator' },
          { kind: 'button', label: 'Last', ariaLabel: 'Last item', danger: true, onSelect: onLast },
        ]}
      />
      <button type="button">Outside</button>
    </>,
  )
  return { trigger: screen.getByRole('button', { name: 'More actions' }), onFirst, onLast }
}

const item = (name: string) => screen.getByRole('menuitem', { name })

test('BAC-93 R-4, R-10: opening moves focus to the first item and sets aria-expanded', () => {
  const { trigger } = renderMenu()
  expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('menu')).toBeNull()

  fireEvent.click(trigger)
  expect(trigger.getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByRole('menu').getAttribute('aria-labelledby')).toBe(trigger.id)
  expect(document.activeElement).toBe(item('First'))
  expect(screen.getByText('Header text')).toBeTruthy()
  expect(screen.getAllByRole('menuitem')).toHaveLength(3)
})

test('Arrow keys wrap, Home and End jump, and the separator is skipped', () => {
  const { trigger } = renderMenu()
  fireEvent.click(trigger)
  const menu = screen.getByRole('menu')

  fireEvent.keyDown(menu, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(item('Middle'))
  fireEvent.keyDown(menu, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(item('Last item'))
  fireEvent.keyDown(menu, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(item('First'))
  fireEvent.keyDown(menu, { key: 'ArrowUp' })
  expect(document.activeElement).toBe(item('Last item'))
  fireEvent.keyDown(menu, { key: 'Home' })
  expect(document.activeElement).toBe(item('First'))
  fireEvent.keyDown(menu, { key: 'End' })
  expect(document.activeElement).toBe(item('Last item'))
})

test('Arrow Up on the trigger opens on the last item, Arrow Down on the first', () => {
  const { trigger } = renderMenu()
  fireEvent.keyDown(trigger, { key: 'ArrowUp' })
  expect(document.activeElement).toBe(item('Last item'))
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(item('First'))
})

test('Escape closes and returns focus to the trigger', () => {
  const { trigger } = renderMenu()
  fireEvent.click(trigger)
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(trigger)
})

test('Tab and a click outside close the menu', () => {
  const { trigger } = renderMenu()
  fireEvent.click(trigger)
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' })
  expect(screen.queryByRole('menu')).toBeNull()

  fireEvent.click(trigger)
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }))
  expect(screen.queryByRole('menu')).toBeNull()

  fireEvent.click(trigger)
  fireEvent.pointerDown(item('First'))
  expect(screen.getByRole('menu')).toBeTruthy()
})

test('choosing an item closes the menu, focuses the trigger and then runs it', () => {
  const { trigger, onLast } = renderMenu()
  fireEvent.click(trigger)
  const last = item('Last item')
  expect(last.className).toContain('danger')
  onLast.mockImplementation(() => expect(document.activeElement).toBe(trigger))
  fireEvent.click(last)
  expect(onLast).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('menu')).toBeNull()
})

test('a link item opens in a new tab with noopener noreferrer', () => {
  const { trigger } = renderMenu()
  fireEvent.click(trigger)
  const link = item('Middle')
  expect(link.getAttribute('href')).toBe('https://example.test/')
  expect(link.getAttribute('target')).toBe('_blank')
  expect(link.getAttribute('rel')).toBe('noopener noreferrer')
})
