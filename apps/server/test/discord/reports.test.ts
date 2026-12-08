import { describe, expect, it } from 'vitest';
import { reportMenusPayload } from '../../src/discord/commands/reportMenus';
import { parseReportId } from '../../src/discord/events/reports';

describe('signalements Discord', () => {
  it('décode les identifiants du formulaire et rejette le reste', () => {
    expect(parseReportId('report:user:123456789012345678')).toEqual({ targetId: '123456789012345678' });
    expect(parseReportId('report:msg:123456789012345678:223456789012345678:323456789012345678')).toEqual({
      targetId: '123456789012345678', channelId: '223456789012345678', messageId: '323456789012345678',
    });
    expect(parseReportId('report:msg:123456789012345678')).toBeNull();
    expect(parseReportId('report:user:abc')).toBeNull();
    expect(parseReportId('ticket:open:1')).toBeNull();
  });
  it('déclare deux menus contextuels (message et membre) valides pour Discord', () => {
    const menus = reportMenusPayload();
    expect(menus.map((m) => m.type)).toEqual([3, 2]);
    expect(menus.every((m) => m.name.length <= 32)).toBe(true);
  });
});
