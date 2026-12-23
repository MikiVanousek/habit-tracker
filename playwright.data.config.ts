import { defineConfig } from '@playwright/test'

/** Data tests: pure logic, no browser and no build. Run with `pnpm test:data`. */
export default defineConfig({
  testDir: 'tests/data',
  forbidOnly: !!process.env.CI,
})
