import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { PUBLIC_URL, createHarness, type Harness } from '../helpers/harness';

let h: Harness;
let url: string;

beforeAll(async () => {
  h = await createHarness();
  await h.app.listen({ port: 0, host: '127.0.0.1' });
  url = `ws://127.0.0.1:${(h.app.server.address() as AddressInfo).port}/api/v1/ws`;
});
afterAll(() => h.close());

function connect(headers: Record<string, string>): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    ws.once('open', () => resolve(ws));
    ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.once('error', reject);
  });
}

function nextMessage(ws: WebSocket, timeoutMs = 500): Promise<string | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    ws.once('message', (data) => {
      clearTimeout(timer);
      resolve((data as Buffer).toString());
    });
  });
}

describe('WebSocket /api/v1/ws', () => {
  it('refuse une connexion sans session (401)', async () => {
    await expect(connect({ origin: PUBLIC_URL })).rejects.toThrow('HTTP 401');
  });

  it('refuse une origine étrangère (403)', async () => {
    const { cookies } = await h.login();
    await expect(connect({ cookie: cookies, origin: 'https://evil.example' })).rejects.toThrow('HTTP 403');
  });

  it('livre les événements autorisés', async () => {
    h.access.decision = { allowed: true, role: 'MODERATOR', grants: new Set(['sanction.view']) };
    const { cookies } = await h.login();
    const ws = await connect({ cookie: cookies, origin: PUBLIC_URL });
    const pending = nextMessage(ws);
    await h.ctx.bus.emit({
      type: 'sanction.created',
      guildId: 'g1',
      at: new Date(),
      data: { sanctionId: 's1', caseNumber: 4, type: 'WARN', targetId: 'u9', moderatorId: 'u1' },
    });
    const msg = JSON.parse((await pending) ?? 'null') as { type: string; data: { caseNumber: number } };
    expect(msg.type).toBe('sanction.created');
    expect(msg.data.caseNumber).toBe(4);
    ws.terminate();
  });

  it('ne livre pas les alertes de sécurité à qui n’a pas security.read', async () => {
    h.access.decision = { allowed: true, role: 'SUPPORT', grants: new Set(['sanction.view']) };
    const { cookies } = await h.login();
    const ws = await connect({ cookie: cookies, origin: PUBLIC_URL });
    const pending = nextMessage(ws, 300);
    await h.ctx.bus.emit({
      type: 'security.alert',
      guildId: 'g1',
      at: new Date(),
      data: { kind: 'raid', level: 'high', summary: 'x' },
    });
    expect(await pending).toBeNull();
    ws.terminate();
  });
});
