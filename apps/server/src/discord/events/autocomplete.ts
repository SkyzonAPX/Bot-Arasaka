import { loadModerationConfig, resolveAccess, type ServiceContext } from '@arasaka/core';
import { Events, type Client } from 'discord.js';

/** Filtre les motifs prédéfinis selon la saisie (insensible à la casse), 25 propositions au maximum (limite de Discord). */
export function matchPresets(presets: readonly string[], typed: string): { name: string; value: string }[] {
  const q = typed.trim().toLowerCase();
  return presets.filter((p) => p.toLowerCase().includes(q)).slice(0, 25).map((p) => ({ name: p.slice(0, 100), value: p }));
}

/**
 * Autocomplétion du champ « motif » avec les motifs prédéfinis de la configuration de modération.
 * Réservée aux membres ayant un accès interne : les autres reçoivent une liste vide (aucune information divulguée).
 */
export function registerAutocomplete(client: Client, services: ServiceContext): void {
  client.on(Events.InteractionCreate, (interaction) => {
    if (!interaction.isAutocomplete()) return;
    void (async () => {
      let choices: { name: string; value: string }[] = [];
      try {
        const focused = interaction.options.getFocused(true);
        if (focused.name === 'motif') {
          const access = await resolveAccess(services, interaction.user.id);
          if (access.allowed) choices = matchPresets((await loadModerationConfig(services)).reasonPresets, focused.value);
        }
      } catch (error) {
        services.logger.warn({ err: error }, 'autocomplétion en échec');
      }
      await interaction.respond(choices).catch(() => undefined);
    })();
  });
}
