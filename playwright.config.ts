import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/ui',
  forbidOnly: !!process.env.CI,
  use: { baseURL: 'http://localhost:4173', ...devices['Pixel 7'], timezoneId: 'Asia/Tokyo' },
  // Tests run against the production build, service worker included.
  webServer: { command: 'pnpm preview --port 4173 --strictPort --bypass-lock', port: 4173, reuseExistingServer: !process.env.CI },
})
