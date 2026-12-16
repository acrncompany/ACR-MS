import { defineConfig } from 'vitest/config';

// Integration tests against a real PostgreSQL (docker compose), ONLY a local database whose name
// ends with _test (acrms_test): backend/.env.test overrides the two URLs of backend/.env, and
// test/support/test-env.ts refuses anything else. `npm run test:e2e` first runs
// test/support/prepare-test-db.ts (create if missing, migrate deploy, global seed).
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    setupFiles: ['./test/support/test-env.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
