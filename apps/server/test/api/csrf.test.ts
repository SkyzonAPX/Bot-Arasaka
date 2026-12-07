import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_URL, createHarness, type Harness } from '../helpers/harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.close());

describe('CSRF et Origin', () => {
  it('refuse un POST sans jeton CSRF', async () => {
    const { cookies } = await h.login();
    const res = await h.app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: { cookie: cookies, origin: PUBLIC_URL } });
    expect(res.statusCode).toBe(403);
  });

  it('refuse un POST avec un mauvais jeton CSRF', async () => {
    const { cookies } = await h.login();
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: cookies, origin: PUBLIC_URL, 'x-csrf-token': 'nope' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('refuse un POST avec un mauvais Origin', async () => {
    const { cookies, csrf } = await h.login();
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: cookies, origin: 'https://evil.example', 'x-csrf-token': csrf },
    });
    expect(res.statusCode).toBe(403);
  });

  it('refuse un POST sans Origin', async () => {
    const { cookies, csrf } = await h.login();
    const res = await h.app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: { cookie: cookies, 'x-csrf-token': csrf } });
    expect(res.statusCode).toBe(403);
  });
});
