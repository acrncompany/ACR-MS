// Vitest setup file of the e2e suite: runs before every spec file is imported, so no spec can
// reach a database other than the local *_test one.
import { loadTestEnv } from './test-db-guard.js';

loadTestEnv();
