import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import App from './App';

test('popup shows the TopicTrail heading', () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: 'TopicTrail' })).toBeTruthy();
});
