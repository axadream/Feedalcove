import { defineConfig } from 'vitest/config'

/** Tests of firestore.rules. Run through `npm run test:rules`, which starts the emulator (needs Java). */
export default defineConfig({
  test: { environment: 'node', include: ['rules-tests/**/*.test.ts'] },
})
