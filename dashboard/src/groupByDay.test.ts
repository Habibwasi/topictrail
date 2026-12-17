import { expect, test } from 'vitest'
import { groupByDay, shortDate } from './groupByDay'

const at = (id: string, date: Date | string) => ({ id, capturedAt: typeof date === 'string' ? date : date.toISOString() })
const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute)
const now = local(15, 12)

test('BAC-93 R-13: today, yesterday and an older day, newest first, with their labels', () => {
  const groups = groupByDay([at('a', local(15, 9)), at('b', local(14, 20)), at('c', local(12, 8)), at('d', local(15, 8))], now)
  expect(groups.map((group) => group.label)).toEqual([
    'Today',
    'Yesterday',
    new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(local(12, 8)),
  ])
  expect(groups[0].items.map((item) => item.id)).toEqual(['a', 'd'])
})

test('R-13: days are local, so 23:30 and 00:30 fall on different days', () => {
  const groups = groupByDay([at('late', local(13, 23, 30)), at('early', local(14, 0, 30))], now)
  expect(groups.map((group) => group.items.map((item) => item.id))).toEqual([['early'], ['late']])
})

test('R-13: days sort newest first whatever the input order', () => {
  const groups = groupByDay([at('old', local(1, 9)), at('new', local(15, 9)), at('mid', local(10, 9))], now)
  expect(groups.map((group) => group.items[0].id)).toEqual(['new', 'mid', 'old'])
})

test('R-13: an unreadable date goes into a last group "Earlier"', () => {
  const groups = groupByDay([at('bad', 'not a date'), at('ok', local(15, 9))], now)
  expect(groups.map((group) => group.label)).toEqual(['Today', 'Earlier'])
  expect(groups[1].items.map((item) => item.id)).toEqual(['bad'])
})

test('R-13: no items, no groups', () => {
  expect(groupByDay([], now)).toEqual([])
})

test('BAC-93 R-24: shortDate is month and day this year, with the year for other years, "" when unreadable', () => {
  const format = (date: Date, withYear: boolean) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: withYear ? 'numeric' : undefined }).format(date)
  expect(shortDate(local(3, 9).toISOString(), now)).toBe(format(local(3, 9), false))
  const lastYear = new Date(2025, 4, 6, 9)
  expect(shortDate(lastYear.toISOString(), now)).toBe(format(lastYear, true))
  expect(shortDate('not a date', now)).toBe('')
})
