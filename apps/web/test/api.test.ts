import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/lib/api';

function jsonResponse(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function setup(response: Response) {
  const fetchImpl = vi.fn().mockResolvedValue(response);
  const onUnauthorized = vi.fn();
  const apiFetch = createApiClient({ fetchImpl, getCsrfToken: () => 'csrf-123', onUnauthorized });
  return { fetchImpl, onUnauthorized, apiFetch };
}

describe('apiFetch', () => {
  it('ajoute le jeton CSRF aux requêtes mutantes', async () => {
    const { fetchImpl, apiFetch } = setup(jsonResponse(200, { ok: true }));
    await apiFetch('/api/v1/x', { method: 'POST', body: { a: 1 } });
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBe('csrf-123');
    expect(init.body).toBe('{"a":1}');
    expect(init.credentials).toBe('include');
  });

  it('n’ajoute pas de jeton CSRF aux lectures', async () => {
    const { fetchImpl, apiFetch } = setup(jsonResponse(200, {}));
    await apiFetch('/api/v1/x');
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBeUndefined();
  });

  it('lève ApiError avec le message du serveur', async () => {
    const { apiFetch } = setup(jsonResponse(403, { error: { code: 'FORBIDDEN', message: 'Permission requise : member.ban' } }));
    await expect(apiFetch('/api/v1/x', { method: 'POST' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 403,
      code: 'FORBIDDEN',
      message: 'Permission requise : member.ban',
    });
  });

  it('signale une session expirée sur 401', async () => {
    const { apiFetch, onUnauthorized } = setup(jsonResponse(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } }));
    await expect(apiFetch('/api/v1/me')).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it('renvoie undefined sur 204', async () => {
    const { apiFetch } = setup(new Response(null, { status: 204 }));
    await expect(apiFetch('/api/v1/x', { method: 'DELETE' })).resolves.toBeUndefined();
  });
});
