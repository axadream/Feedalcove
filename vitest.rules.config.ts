import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

/** Tests against the Firestore emulator. Run through `npm run test:rules`, which starts the emulator (needs Java). */
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // The files share one emulator, and each of them clears it.
  test: { environment: 'node', include: ['rules-tests/**/*.test.ts'], fileParallelism: false },
})
