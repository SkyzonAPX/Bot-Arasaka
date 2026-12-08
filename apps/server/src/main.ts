import {
  ActivityIngestor,
  closeAllOpenVoiceSessions,
  EventBus,
  JobRegistry,
  createLogger,
  getPrisma,
  grantsForActor,
  loadEnv,
  registerLogSubscribers,
  resolveAccess,
  type ServiceContext,
} from '@arasaka/core';
import { buildApp } from './api/app';
import { createDiscordOAuthClient } from './api/auth/oauth';
import { createDiscordClient } from './discord/client';
import { buildRegistry } from './discord/commands';
import { syncGuildCommands } from './discord/customCommands';
import { registerDiscordEvents } from './discord/events';
import { DiscordJsGateway } from './discord/gatewayAdapter';
import { registerJobHandlers } from './jobs/handlers';
import { startJobRunner } from './jobs/runner';
import { startMemberSnapshots } from './jobs/snapshots';

const env = loadEnv(process.env);
const logger = createLogger(env.LOG_LEVEL);

const client = createDiscordClient({ presence: env.ENABLE_PRESENCE_INTENT });
const bus = new EventBus((error) => logger.error({ err: error }, 'abonné d’événement défaillant'));

const ctx: ServiceContext = {
  prisma: getPrisma(),
  gateway: new DiscordJsGateway(client, env.DISCORD_GUILD_ID),
  bus,
  logger,
  guildId: env.DISCORD_GUILD_ID,
  ownerIds: env.OWNER_DISCORD_IDS,
  now: () => new Date(),
  grantsFor: (actor) => grantsForActor(ctx, actor),
};

const ingestor = new ActivityIngestor(ctx);
ingestor.start();

registerDiscordEvents({
  ingestor,
  client,
  registry: buildRegistry(),
  services: ctx,
  runtime: { client, startedAt: new Date(), version: process.env.npm_package_version ?? 'dev' },
});

const syncCommands = () => syncGuildCommands(ctx, { token: env.DISCORD_TOKEN, clientId: env.DISCORD_CLIENT_ID, guildId: env.DISCORD_GUILD_ID });

const app = buildApp({
  ctx,
  syncCommands,
  config: { publicUrl: env.PUBLIC_URL, sessionSecret: env.SESSION_SECRET },
  oauth: createDiscordOAuthClient({
    clientId: env.DISCORD_CLIENT_ID,
    clientSecret: env.DISCORD_CLIENT_SECRET,
    redirectUri: `${env.PUBLIC_URL}/api/v1/auth/callback`,
  }),
  accessResolver: (id) => resolveAccess(ctx, id),
});

registerLogSubscribers(ctx);

const jobs = new JobRegistry();
registerJobHandlers(jobs);
const stopJobs = startJobRunner(ctx, jobs);
const stopSnapshots = startMemberSnapshots(ctx);

await client.login(env.DISCORD_TOKEN);
await app.listen({ port: env.PORT, host: env.HOST });
// Les commandes personnalisées créées depuis le tableau de bord sont publiées à chaque démarrage (échec non bloquant).
syncCommands().catch((e: unknown) => logger.warn({ err: e }, 'publication des commandes en échec'));
logger.info({ port: env.PORT }, 'API démarrée');

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'arrêt en cours');
  stopJobs();
  stopSnapshots();
  await app.close();
  await client.destroy(); // plus aucun évènement n’arrive après ce point
  await ingestor.stop();
  await closeAllOpenVoiceSessions(ctx).catch((e: unknown) => logger.warn({ err: e }, 'fermeture des sessions vocales en échec'));
  await ctx.prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
