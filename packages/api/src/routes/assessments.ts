import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { buildCommentPreview } from '../github/comment-preview.js';
import { githubReaderFor, PrUrlError, parsePrUrl } from '../github/reader.js';
import { gitlabReaderFor } from '../gitlab/reader.js';
import {
  AssessmentRequestBody,
  createAssessment,
  getAssessmentReport,
  IdempotencyConflictError,
  listAssessments,
  NotFoundError,
  parseCommitFilter,
  parsePrFilter,
} from '../services/assessments.js';

// §15 G2: el informe se persiste una sola vez y se sirve igual desde web y
// MCP. Estas rutas sólo leen lo persistido o encolan el trabajo; READY se
// anuncia después de guardar (INV 5).
export const assessmentRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    '/api/assessments',
    {
      config: { scopes: ['write'] },
      schema: { body: AssessmentRequestBody },
    },
    async (req, reply) => {
      const body = req.body as z.infer<typeof AssessmentRequestBody>;
      try {
        const { assessment, created, pr } = await createAssessment({
          db: app.db,
          worker: app.assessmentWorker,
          body,
          analyzerVersion: app.lain.analyzerVersion,
          github: githubReaderFor(app.config),
          gitlab: gitlabReaderFor(app.config),
        });
        // El runner trabaja en segundo plano; el cliente observa el progreso
        // por GET y los eventos. La segunda llamada reutiliza la promesa en
        // vuelo: nunca hay dos trabajos activos para el mismo digest (INV 4).
        void app.assessmentWorker.run(assessment.id).catch((err: unknown) => {
          req.log.error({ err, assessmentId: assessment.id }, 'assessment run failed');
        });
        return reply.code(created ? 201 : 200).send({
          assessment,
          created,
          ...(pr ? { pr } : {}),
          dryRun: true,
        });
      } catch (e) {
        if (e instanceof IdempotencyConflictError) {
          return reply
            .code(409)
            .send({ type: 'about:blank', title: 'Conflict', status: 409, detail: e.message });
        }
        if (e instanceof NotFoundError) {
          return reply
            .code(404)
            .send({ type: 'about:blank', title: 'Not Found', status: 404, detail: e.message });
        }
        throw e;
      }
    },
  );

  // Listado de informes persistidos; opcionalmente por organización.
  app.get(
    '/api/assessments',
    {
      config: { scopes: ['read'] },
      schema: {
        querystring: z
          .object({
            orgId: z.string().min(1).optional(),
            pr: z.string().min(1).optional(),
            // ?repo=OpenShell&head=<sha>[&base=<sha>]: the reports of those commits (prefixes allowed).
            repo: z.string().min(1).optional(),
            head: z.string().min(1).optional(),
            base: z.string().min(1).optional(),
          })
          .loose(),
      },
    },
    async (req, reply) => {
      const { orgId, pr, repo, head, base } = req.query as {
        orgId?: string;
        pr?: string;
        repo?: string;
        head?: string;
        base?: string;
      };
      const wantsCommits = repo !== undefined || head !== undefined || base !== undefined;
      const commitFilter = wantsCommits ? parseCommitFilter({ repo, head, base }) : undefined;
      if (wantsCommits && !commitFilter) {
        return reply.code(400).send({
          type: 'about:blank',
          title: 'Bad Request',
          status: 400,
          detail:
            'repo and head are required together; head and base are hex commit hashes (7 to 40 characters)',
        });
      }
      // ?pr=owner/repo#123 devuelve sólo los informes de ese PR (filas ligeras, sin el motor).
      const prFilter = pr === undefined ? undefined : parsePrFilter(pr);
      if (pr !== undefined && !prFilter) {
        return reply.code(400).send({
          type: 'about:blank',
          title: 'Bad Request',
          status: 400,
          detail: 'pr must look like owner/repo#123',
        });
      }
      return {
        assessments: await listAssessments(app.db, {
          ...(orgId ? { orgId } : {}),
          ...(prFilter ? { pr: prFilter } : {}),
          ...(commitFilter ? { commits: commitFilter } : {}),
        }),
      };
    },
  );

  app.get(
    '/api/assessments/:id',
    {
      config: { scopes: ['read'] },
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const report = await getAssessmentReport(app.db, id);
      if (!report) {
        return reply.code(404).send({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          detail: `assessment ${id} not found`,
        });
      }
      return { assessment: report };
    },
  );

  app.get(
    '/api/assessments/:id/events',
    {
      config: { scopes: ['read'] },
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const exists = await app.assessmentWorker.get(id);
      if (!exists) {
        return reply.code(404).send({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          detail: `assessment ${id} not found`,
        });
      }
      return { events: await app.assessmentWorker.events(id) };
    },
  );

  // Preview del comentario que se publicaría. DRY RUN: se genera localmente y
  // NUNCA se envía a GitHub. Conserva el SHA evaluado y los límites de
  // cobertura (§2), que es lo que hace revisable el informe antes de decidir.
  // Explains a finished assessment again (new explanation revision; the report and status are
  // untouched). Write scope: it calls the model and the engine's snapshot views.
  app.post(
    '/api/assessments/:id/reexplain',
    {
      config: { scopes: ['write'] },
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const result = await app.assessmentWorker.reexplain(id);
      if (result.ok)
        return { revision: result.revision, status: result.status, model: result.model };
      const code =
        result.reason === 'not_found' ? 404 : result.reason === 'not_finished' ? 409 : 502;
      return reply.code(code).send({
        type: 'about:blank',
        title: code === 404 ? 'Not Found' : code === 409 ? 'Conflict' : 'Bad Gateway',
        status: code,
        detail: result.detail,
      });
    },
  );

  app.get(
    '/api/assessments/:id/comment-preview',
    {
      config: { scopes: ['read'] },
      schema: {
        params: z.object({ id: z.string().min(1) }),
        querystring: z.object({ evidence: z.coerce.boolean().optional() }).loose(),
      },
    },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const { evidence } = req.query as { evidence?: boolean };
      const report = await getAssessmentReport(app.db, id);
      if (!report) {
        return reply.code(404).send({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          detail: `assessment ${id} not found`,
        });
      }
      return { preview: buildCommentPreview(report, { includeEvidence: evidence === true }) };
    },
  );

  // Resolver una URL de PR antes de iniciar nada: repositorio, base, head y
  // alcance (§2). Sólo lectura; no crea la evaluación.
  app.post(
    '/api/pr/resolve',
    {
      config: { scopes: ['read'] },
      schema: { body: z.object({ url: z.string().url() }) },
    },
    async (req, reply) => {
      const { url } = req.body as { url: string };
      const gitlab = gitlabReaderFor(app.config);
      const isGitLab = gitlab.canHandle(url);
      try {
        if (!isGitLab) parsePrUrl(url);
      } catch (e) {
        return reply.code(400).send({
          type: 'about:blank',
          title: 'Bad Request',
          status: 400,
          detail: e instanceof Error ? e.message : 'invalid PR url',
        });
      }
      const reader = isGitLab ? gitlab : githubReaderFor(app.config);
      try {
        const pr = await reader.fetchPr(url);
        return {
          pr,
          dryRun: true,
          note: 'Read-only: resolving a request posts nothing. Automatic reviews can post an advisory comment when enabled.',
        };
      } catch (e) {
        const code = e instanceof PrUrlError ? e.code : 'http_error';
        return reply.code(code === 'not_found' ? 404 : 502).send({
          type: 'about:blank',
          title: code === 'not_found' ? 'Not Found' : 'Upstream Error',
          status: code === 'not_found' ? 404 : 502,
          detail: e instanceof Error ? e.message : 'GitHub read failed',
        });
      }
    },
  );
};
