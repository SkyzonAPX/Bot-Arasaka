import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../helpers/harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.close());

describe('limites de débit des routes sensibles', () => {
  it('limite les exports à 10 requêtes par minute (même refusées) puis répond 429, sans affecter les routes ordinaires', async () => {
    const { cookies } = await h.login();
    const headers = { cookie: cookies };
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await h.app.inject({ method: 'GET', url: '/api/v1/config/export', headers })).statusCode);
    expect(codes.slice(0, 10).every((c) => c !== 429)).toBe(true);
    expect(codes[10]).toBe(429);
    expect((await h.app.inject({ method: 'GET', url: '/api/v1/me', headers })).statusCode).toBe(200);
  });
});
