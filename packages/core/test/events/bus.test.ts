import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/events/bus';

describe('EventBus', () => {
  it('livre un événement à ses abonnés', async () => {
    const bus = new EventBus();
    const seen: string[] = [];
    bus.on('config.changed', (e) => void seen.push(e.data.module));
    await bus.emit({ type: 'config.changed', guildId: 'g', at: new Date(), data: { module: 'automod' } });
    expect(seen).toEqual(['automod']);
  });

  it('un abonné qui lève n’empêche pas les autres', async () => {
    const errors: unknown[] = [];
    const bus = new EventBus((e) => errors.push(e));
    const seen: number[] = [];
    bus.on('config.changed', () => {
      throw new Error('boom');
    });
    bus.on('config.changed', () => void seen.push(2));
    bus.on('config.changed', async () => {
      await Promise.resolve();
      throw new Error('async boom');
    });
    await bus.emit({ type: 'config.changed', guildId: 'g', at: new Date(), data: { module: 'x' } });
    expect(seen).toEqual([2]);
    expect(errors).toHaveLength(2);
  });

  it('onAny reçoit tous les événements et peut se désabonner', async () => {
    const bus = new EventBus();
    const types: string[] = [];
    const off = bus.onAny((e) => void types.push(e.type));
    await bus.emit({ type: 'config.changed', guildId: 'g', at: new Date(), data: { module: 'x' } });
    off();
    await bus.emit({ type: 'config.changed', guildId: 'g', at: new Date(), data: { module: 'y' } });
    expect(types).toEqual(['config.changed']);
  });
});
