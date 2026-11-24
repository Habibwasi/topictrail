import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  // Fixed time zone so the day-range tests (BAC-59 R-10) pass the same on a UTC CI runner.
  test: { environment: 'jsdom', env: { TZ: 'Europe/Copenhagen' } },
})
