import { defineConfig } from 'vitest/config';

// Les tests à base de données créent un schéma et migrent : prévoir de la marge en parallèle.
export default defineConfig({ test: { hookTimeout: 60_000, testTimeout: 30_000 } });
