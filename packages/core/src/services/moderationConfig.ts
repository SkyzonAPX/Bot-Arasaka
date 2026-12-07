import type { ModerationConfig } from '@arasaka/shared';
import type { ServiceContext } from '../context';
import { loadModuleConfig } from './config';

/** Lit la configuration de modération du serveur (valeurs par défaut si absente ou invalide). */
export function loadModerationConfig(ctx: ServiceContext): Promise<ModerationConfig> {
  return loadModuleConfig(ctx, 'moderation');
}
