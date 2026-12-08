import { exportConfig, exportLogs, getAppearance, getConfig, importConfig, searchLogs, updateConfig } from '@arasaka/core';
import { logExportQuerySchema, logQuerySchema, moduleParamSchema } from '@arasaka/shared';
import type { ModuleName } from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import { EXPORT_LIMIT } from './limits';
import type { ApiDeps } from '../types';

const strip = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function registerLogRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;

  app.get('/api/v1/logs', { preHandler: guard }, (req) => {
    const { page, pageSize, ...filter } = logQuerySchema.parse(req.query);
    return searchLogs(ctx, req.auth!.actor, strip(filter), { page, pageSize });
  });

  app.get('/api/v1/logs/export', { preHandler: guard, ...EXPORT_LIMIT }, async (req, reply) => {
    const { format, ...filter } = logExportQuerySchema.parse(req.query);
    const out = await exportLogs(ctx, req.auth!.actor, strip(filter), format);
    return reply
      .header('content-type', out.contentType)
      .header('content-disposition', `attachment; filename="${out.filename}"`)
      .header('x-content-type-options', 'nosniff')
      .send(out.body);
  });

  // Public : thème et marque du tableau de bord (aucune donnée sensible), appliqués dès la page de connexion.
  app.get('/api/v1/appearance', () => getAppearance(ctx));

  app.get('/api/v1/config', { preHandler: guard }, (req) => getConfig(ctx, req.auth!.actor));

  app.get('/api/v1/config/export', { preHandler: guard, ...EXPORT_LIMIT }, async (req, reply) => {
    const bundle = await exportConfig(ctx, req.auth!.actor);
    return reply
      .header('content-type', 'application/json; charset=utf-8')
      .header('content-disposition', 'attachment; filename="arasaka-config.json"')
      .header('x-content-type-options', 'nosniff')
      .send(JSON.stringify(bundle, null, 2));
  });
  app.post('/api/v1/config/import', { preHandler: guard, ...EXPORT_LIMIT }, (req) => {
    const body = (req.body ?? {}) as { bundle?: unknown; dryRun?: unknown };
    return importConfig(ctx, req.auth!.actor, body.bundle, { dryRun: body.dryRun === true });
  });

  app.put<{ Params: { module: string } }>('/api/v1/config/:module', { preHandler: guard }, (req) => {
    const name = moduleParamSchema.parse(req.params.module) as ModuleName;
    return updateConfig(ctx, req.auth!.actor, name, req.body);
  });
}
