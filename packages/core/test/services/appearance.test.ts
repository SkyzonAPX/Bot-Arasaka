import { isSafeCss } from '@arasaka/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as config from '../../src/services/config';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());
const actor: Actor = { source: 'dashboard', discordUserId: 'admin' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS): ServiceContext {
  return {
    prisma: db.prisma,
    gateway: new FakeGateway({ ownerId: 'o', botId: 'b' }),
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: [],
    now: () => new Date('2026-03-01T12:00:00Z'),
    grantsFor: () => Promise.resolve(new Set(grants)),
  };
}

describe('apparence du site', () => {
  it('lit les valeurs d’origine sans aucun droit', async () => {
    const a = await config.getAppearance(makeCtx([]));
    expect(a).toMatchObject({ brandName: 'Arasaka', logoUrl: null, accentColor: null, customCss: '' });
  });

  it('enregistre marque, couleurs et CSS, puis les relit', async () => {
    const ctx = makeCtx();
    await config.updateConfig(ctx, actor, 'appearance', { brandName: 'Nova', accentColor: '#3b82f6', customCss: '.x{color:red}' });
    expect(await config.getAppearance(ctx)).toMatchObject({ brandName: 'Nova', accentColor: '#3b82f6', customCss: '.x{color:red}' });
  });

  it('exige config.write pour modifier', async () => {
    await expect(config.updateConfig(makeCtx(['config.read']), actor, 'appearance', { brandName: 'X' })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuse une couleur invalide et un logo qui n’est ni https ni image intégrée', async () => {
    const ctx = makeCtx();
    await expect(config.updateConfig(ctx, actor, 'appearance', { accentColor: 'rouge' })).rejects.toBeInstanceOf(ValidationError);
    await expect(config.updateConfig(ctx, actor, 'appearance', { logoUrl: 'http://exemple.fr/a.png' })).rejects.toBeInstanceOf(ValidationError);
    await expect(config.updateConfig(ctx, actor, 'appearance', { logoUrl: 'data:image/svg+xml;base64,AAAA' })).rejects.toBeInstanceOf(ValidationError);
    await config.updateConfig(ctx, actor, 'appearance', { logoUrl: 'data:image/png;base64,iVBORw0KGgo=' });
  });

  it('refuse le CSS qui charge une ressource externe', async () => {
    const ctx = makeCtx();
    for (const css of ['@import "https://x.fr/a.css";', 'a{background:url(https://x.fr/p.png)}', 'a{background:url( "//x.fr/p.png")}', 'a{background:image-set("p.png" 1x)}', 'a{b:\\75rl(x)}', '</style><script>']) {
      await expect(config.updateConfig(ctx, actor, 'appearance', { customCss: css })).rejects.toBeInstanceOf(ValidationError);
    }
  });

  it('accepte le CSS ordinaire et les images intégrées', () => {
    expect(isSafeCss('.a{color:#fff;--x:1}')).toBe(true);
    expect(isSafeCss('.a{background:url(data:image/png;base64,AAAA)}')).toBe(true);
    expect(isSafeCss('.a{background:url(data:text/html,<b>)}')).toBe(false);
  });
});
