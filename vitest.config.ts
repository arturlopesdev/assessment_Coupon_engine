import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // node:sqlite prints an "experimental" warning on Node 22; it is noise in test output.
    poolOptions: { forks: { execArgv: ['--no-warnings=ExperimentalWarning'] } },
  },
});
