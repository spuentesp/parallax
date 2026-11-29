import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  AnnotationsBody,
  listServiceAnnotations,
  upsertServiceAnnotations,
} from '../services/annotations.js';

// Anotaciones de servicios (owner, criticality, ...) leídas de Confluence.
//
//   POST /api/annotations  scope `annotate`  — escribe anotaciones (sólo esto
//                                           puede hacer un token `annotate`).
//   GET  /api/annotations  scope `read`      — las lee (la app de Bitbucket).
//
// El orgId siempre es el del token que llama: no se puede escribir ni leer en
// nombre de otra organización.
export const annotationRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    '/api/annotations',
    {
      config: { scopes: ['annotate'] },
      schema: { body: AnnotationsBody },
    },
    async (req, reply) => {
      const body = req.body as z.infer<typeof AnnotationsBody>;
      // The auth hook guarantees a token (and its orgId) on every non-public /api route.
      const orgId = req.authToken?.orgId;
      if (!orgId) {
        return reply.code(401).send({
          type: 'about:blank',
          title: 'Unauthorized',
          status: 401,
          detail: 'missing bearer token',
        });
      }
      const { stored, skipped } = upsertServiceAnnotations(app.db, orgId, body.annotations);
      return { stored, skipped };
    },
  );

  app.get(
    '/api/annotations',
    {
      config: { scopes: ['read'] },
      schema: {
        querystring: z
          .object({
            // ?services=nemoclaw,openshell-sdk limita la respuesta a esos servicios.
            services: z.string().optional(),
          })
          .loose(),
      },
    },
    async (req) => {
      const { services } = req.query as { services?: string };
      const list = (services ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 100);
      const orgId = req.authToken?.orgId;
      if (!orgId) return { annotations: [] };
      return {
        annotations: await listServiceAnnotations(
          app.db,
          orgId,
          list.length > 0 ? list : undefined,
        ),
      };
    },
  );
};
