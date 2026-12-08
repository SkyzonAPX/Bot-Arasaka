import { loadEnv } from '@arasaka/core';
import { REST, Routes } from 'discord.js';
import { buildRegistry } from '../discord/commands';
import { reportMenusPayload } from '../discord/commands/reportMenus';

const dryRun = process.argv.includes('--dry-run');
const payload = [...buildRegistry().payload(), ...reportMenusPayload()];

if (dryRun) {
  console.log(`${payload.length} commande(s) valides : ${payload.map((c) => `/${c.name}`).join(', ')}`);
  process.exit(0);
}

const env = loadEnv(process.env);
const rest = new REST().setToken(env.DISCORD_TOKEN);
await rest.put(Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DISCORD_GUILD_ID), { body: payload });
console.log(`${payload.length} commande(s) enregistrées sur le serveur ${env.DISCORD_GUILD_ID}.`);
