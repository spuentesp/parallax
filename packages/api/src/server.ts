import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AppConfig } from './config.js';
// Plugins
import assessmentWorkerPlugin from './plugins/assessment-worker.js';
import authPlugin from './plugins/auth.js';
import dbPlugin from './plugins/db.js';
import errorHandler from './plugins/error-handler.js';
import lainAdapterPlugin from './plugins/lain-adapter.js';
import orgGraphPlugin from './plugins/org-graph.js';
import { annotationRoutes } from './routes/annotations.js';
import { assessmentRoutes } from './routes/assessments.js';
import { bindingCheckRoutes } from './routes/binding-check.js';
import { ciRoutes } from './routes/ci.js';
import { contractDetailRoutes } from './routes/contract-detail.js';
import { contractRoutes } from './routes/contracts.js';
import { conversationRoutes } from './routes/conversations.js';
import { coverageBreakdownRoutes } from './routes/coverage-breakdown.js';
import { coverageLedgerRoutes } from './routes/coverage-ledger.js';
import { docsRoutes } from './routes/docs.js';
import { graphQueryRoutes } from './routes/graph-query.js';
// API routes (all under /api/)
import { healthRoutes } from './routes/health.js';
import { implementationRoutes } from './routes/implementation.js';
import { looseEndsRoutes } from './routes/loose-ends.js';
import { mapRoutes } from './routes/map.js';
// MCP + Web
import { mcpRoutes } from './routes/mcp.js';
import { officialDocsRoutes } from './routes/official-docs.js';
import { orgsRoutes } from './routes/orgs.js';
import { prRequestRoutes } from './routes/pr-requests.js';
import { proposalRoutes } from './routes/proposals.js';
import { publicationRoutes } from './routes/publications.js';
import { qnxRoutes } from './routes/qnx.js';
import { queryRoutes } from './routes/query.js';
import { recommendationsRoutes } from './routes/recommendations.js';
import { symbolLinksRoutes } from './routes/symbol-links.js';
import { traceRoutes } from './routes/trace.js';
import { webRoutes } from './routes/web.js';
import { whoamiRoutes } from './routes/whoami.js';
import { workspaceRoutes } from './routes/workspaces.js';

export async function buildApp(config: AppConfig): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL ?? 'info' },
    // The boot handshake with an engine that is still loading its graph can take longer than
    // Fastify's 10 s plugin default (observed on a 2-CPU VM with two engines starting together).
    pluginTimeout: 90_000,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('config', config);

  // Order matters: error-handler first, then auth, then db, then lain.
  await app.register(errorHandler);
  await app.register(authPlugin);
  await app.register(dbPlugin);
  await app.register(lainAdapterPlugin);
  await app.register(orgGraphPlugin);
  await app.register(assessmentWorkerPlugin);

  // API routes.
  await app.register(healthRoutes);
  await app.register(orgsRoutes);
  await app.register(assessmentRoutes);
  await app.register(annotationRoutes);
  await app.register(prRequestRoutes);
  await app.register(proposalRoutes);
  await app.register(publicationRoutes);
  await app.register(qnxRoutes);
  await app.register(queryRoutes);
  await app.register(workspaceRoutes);
  await app.register(mapRoutes);
  await app.register(conversationRoutes);
  await app.register(contractRoutes);
  await app.register(looseEndsRoutes);
  await app.register(contractDetailRoutes);
  await app.register(bindingCheckRoutes);
  await app.register(symbolLinksRoutes);
  await app.register(recommendationsRoutes);
  await app.register(coverageBreakdownRoutes);
  await app.register(coverageLedgerRoutes);
  await app.register(graphQueryRoutes);
  await app.register(implementationRoutes);
  await app.register(docsRoutes);
  await app.register(officialDocsRoutes);
  await app.register(traceRoutes);
  await app.register(whoamiRoutes);
  await app.register(ciRoutes);

  // MCP (http-sse transport).
  await app.register(mcpRoutes);

  // Web bundle (must be last: its notFoundHandler is the SPA fallback).
  await app.register(webRoutes);

  return app;
}
