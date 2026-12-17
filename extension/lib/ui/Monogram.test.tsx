import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import Monogram, { MONOGRAM_COLOURS, monogramFor } from './Monogram';

afterEach(cleanup);

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

test('R-5: the letter is the first letter of the host without www., upper case; empty gives "?"', () => {
  expect(monogramFor('www.youtube.com').letter).toBe('Y');
  expect(monogramFor('bank.example').letter).toBe('B');
  expect(monogramFor('').letter).toBe('?');
});

test('R-5: the same host always gets the same colour, www. or not', () => {
  expect(monogramFor('example.com').colour).toBe(monogramFor('example.com').colour);
  expect(monogramFor('www.example.com').colour).toBe(monogramFor('example.com').colour);
  expect(MONOGRAM_COLOURS).toContain(monogramFor('example.com').colour);
});

test('R-5: white text on every colour has contrast of at least 4.5:1', () => {
  for (const colour of MONOGRAM_COLOURS) {
    expect((1 + 0.05) / (luminance(colour) + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
});

test('R-5: the monogram is decorative', () => {
  const { container } = render(<Monogram host="example.com" />);
  expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
});
