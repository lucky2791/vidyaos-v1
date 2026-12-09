import { defineConfig } from 'vitest/config';
// Tests that need no database: they never reset or touch one.
export default defineConfig({ test: { include: ['test/**/*.unit.ts'] } });
