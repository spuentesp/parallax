import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import * as schema from '../db/schema.js';
import { isLainCallError } from '../lain-adapter/errors.js';
import {
  buildQnxImpactResponse,
  buildQnxMapResponse,
  isQnxUnsupportedError,
  parseRawQnxMap,
} from '../qnx/index.js';

const params = z.object({ id: z.string().min(1) });

const mapQuery = z.object({
  path_prefix: z.string().min(1).optional(),
  struct: z.string().min(1).optional(),
  repo: z.string().min(1).optional(),
});

const impactQuery = z.object({
  struct: z.string().min(1),
  path: z.string().min(1).optional(),
});

export const qnxRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/api/workspaces/:id/qnx/map',
    { config: { scopes: ['read'] }, schema: { params, querystring: mapQuery } },
    async (req, reply) => {
      const { id } = req.params as z.infer<typeof params>;
      const { path_prefix, struct, repo } = req.query as z.infer<typeof mapQuery>;

      const [ws] = await app.db
        .select()
        .from(schema.workspace)
        .where(eq(schema.workspace.id, id))
        .limit(1);
      if (!ws) {
        return reply.code(404).send({ code: 'WorkspaceNotFound', message: 'Workspace not found' });
      }
      if (!ws.lainUrl) {
        return reply.code(501).send({
          code: 'QnxNotSupported',
          message: 'Workspace has no Lain engine configured',
        });
      }

      try {
        const adapter = await app.lainClientFor({
          lainUrl: ws.lainUrl,
          apiVersion: '1',
          timeoutMs: 30_000,
        });
        const raw = await adapter.getQnxIpcMap({
          snapshot: 'live',
          ...(path_prefix ? { path_prefix } : {}),
          ...(repo ? { repo } : {}),
        });
        return buildQnxMapResponse(raw, { ...(struct ? { struct } : {}) });
      } catch (err) {
        if (isQnxUnsupportedError(err)) {
          return reply.code(501).send({
            code: 'QnxNotSupported',
            message: 'QNX message map is not supported by this engine',
          });
        }
        return reply.code(502).send({
          code: 'LainUnavailable',
          message: isLainCallError(err) ? err.message : 'Lain engine unreachable',
        });
      }
    },
  );

  app.get(
    '/api/workspaces/:id/qnx/impact',
    { config: { scopes: ['read'] }, schema: { params, querystring: impactQuery } },
    async (req, reply) => {
      const { id } = req.params as z.infer<typeof params>;
      const { struct, path } = req.query as z.infer<typeof impactQuery>;

      const [ws] = await app.db
        .select()
        .from(schema.workspace)
        .where(eq(schema.workspace.id, id))
        .limit(1);
      if (!ws) {
        return reply.code(404).send({ code: 'WorkspaceNotFound', message: 'Workspace not found' });
      }
      if (!ws.lainUrl) {
        return reply.code(501).send({
          code: 'QnxNotSupported',
          message: 'Workspace has no Lain engine configured',
        });
      }

      try {
        const adapter = await app.lainClientFor({
          lainUrl: ws.lainUrl,
          apiVersion: '1',
          timeoutMs: 30_000,
        });
        const raw = await adapter.getQnxIpcMap({
          snapshot: 'live',
          ...(path ? { path_prefix: path } : {}),
        });
        const impact = buildQnxImpactResponse(raw, struct, path);
        if (!impact) {
          const { unresolvedCount } = parseRawQnxMap(raw);
          return reply.code(404).send({
            code: 'QnxStructNotFound',
            struct,
            ...(path ? { path } : {}),
            message: `Struct "${struct}" is not in the QNX message map${path ? ` on ${path}` : ''}. ${unresolvedCount} call${unresolvedCount === 1 ? '' : 's'} could not be resolved, and only C sources are read.`,
            unresolved_calls: unresolvedCount,
            complete: false,
          });
        }
        return impact;
      } catch (err) {
        if (isQnxUnsupportedError(err)) {
          return reply.code(501).send({
            code: 'QnxNotSupported',
            message: 'QNX message map is not supported by this engine',
          });
        }
        return reply.code(502).send({
          code: 'LainUnavailable',
          message: isLainCallError(err) ? err.message : 'Lain engine unreachable',
        });
      }
    },
  );
};
