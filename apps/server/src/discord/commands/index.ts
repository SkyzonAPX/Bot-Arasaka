import { auditCommand } from './audit';
import { botCommand } from './bot';
import { channelCommand } from './channel';
import { moderationCommand } from './moderation';
import { privacyCommand } from './privacy';
import { roleCommand } from './role';
import { serverCommand } from './server';
import { staffCommand } from './staff';
import { userCommand } from './user';
import { CommandRegistry } from './registry';

/** Liste unique des commandes ; les modules suivants s'y ajoutent. */
export function buildRegistry(): CommandRegistry {
  const registry = new CommandRegistry();
  for (const c of [botCommand, userCommand, moderationCommand, roleCommand, channelCommand, serverCommand, staffCommand, auditCommand, privacyCommand]) registry.register(c);
  return registry;
}
