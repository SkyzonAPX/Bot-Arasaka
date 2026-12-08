import { getPrisma, loadEnv } from '@arasaka/core';
import { buildRegistry } from '../discord/commands';
import { reportMenusPayload } from '../discord/commands/reportMenus';
import { syncGuildCommands } from '../discord/customCommands';

const dryRun = process.argv.includes('--dry-run');
const payload = [...buildRegistry().payload(), ...reportMenusPayload()];

if (dryRun) {
  console.log(`${payload.length} commande(s) valides : ${payload.map((c) => `/${c.name}`).join(', ')}`);
  process.exit(0);
}

const env = loadEnv(process.env);
// Publie aussi les commandes personnalisées actives (base de données), pour ne pas les écraser.
const custom = await syncGuildCommands({ prisma: getPrisma(), guildId: env.DISCORD_GUILD_ID }, { token: env.DISCORD_TOKEN, clientId: env.DISCORD_CLIENT_ID, guildId: env.DISCORD_GUILD_ID });
console.log(`${payload.length} commande(s) intégrée(s) et ${custom} personnalisée(s) enregistrées sur le serveur ${env.DISCORD_GUILD_ID}.`);
process.exit(0);
