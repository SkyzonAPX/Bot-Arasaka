import { botCommand } from './bot';
import { CommandRegistry } from './registry';

/** Liste unique des commandes ; les modules suivants s'y ajoutent. */
export function buildRegistry(): CommandRegistry {
  const registry = new CommandRegistry();
  registry.register(botCommand);
  return registry;
}
