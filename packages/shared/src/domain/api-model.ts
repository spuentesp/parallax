import { z } from 'zod';
import { CodeImpactSchema } from './code-impact.js';

// Contrato único entre superficies: estos schemas son la fuente de verdad de
// los modelos que la API sirve y el web consume. Los tipos de
// `packages/web/src/api/hooks.ts` y de `services/assessments.ts` se derivan de
// aquí con `z.infer` — nadie vuelve a escribirlos a mano (feature isolation
// nace de interfaces paralelas).

/**
 * Detalle de un cambio de mensaje QNX (`changes[].qnx` de diff_contracts). Los campos van en
 * orden de declaración: QNX copia el mensaje como memoria, así que el orden es el contrato.
 */
export const QnxChangeSchema = z.object({
  change: z.string(),
  struct: z.string(),
  header: z.string(),
  fields_old: z.array(z.string()),
  fields_new: z.array(z.string()),
  conditional: z.boolean(),
  sites: z.array(
    z.object({
      repo: z.string(),
      path: z.string(),
      line: z.number(),
      site_kind: z.string(),
      association: z.string(),
    }),
  ),
});
export type QnxChange = z.infer<typeof QnxChangeSchema>;

/** El objeto `qnx` de un cambio, o null si falta o no tiene la forma esperada. */
export function qnxChange(raw: unknown): QnxChange | null {
  const parsed = QnxChangeSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Startup waitfor entry from mkifs buildfiles or post_start scripts. */
export const QnxWaitforSchema = z.object({
  binary: z.string().nullable().default(null),
  buildfile: z.string(),
  line: z.number(),
  site: z.string(),
});
export type QnxWaitfor = z.infer<typeof QnxWaitforSchema>;

/** Image entry recorded from mkifs buildfiles. */
export const QnxImageEntrySchema = z.object({
  target: z.string(),
  buildfile: z.string(),
  line: z.number(),
  site: z.string(),
});
export type QnxImageEntry = z.infer<typeof QnxImageEntrySchema>;

/** Unresolved QNX IPC call site reported by get_qnx_ipc_map. */
export const QnxUnresolvedSchema = z.object({
  id: z.string().optional(),
  repo: z.string(),
  path: z.string(),
  line: z.number(),
  reason: z.string(),
  commit: z.string().optional(),
  text: z.string().optional(),
});
export type QnxUnresolved = z.infer<typeof QnxUnresolvedSchema>;

/** Un path del namespace QNX, como lo devuelve get_qnx_ipc_map. */
export const QnxHubSchema = z.object({
  name: z.string(),
  service: z.string(),
  servers: z.array(
    z.object({
      repo: z.string(),
      path: z.string(),
      line: z.number(),
      call: z.string(),
      /** Responde también por todo lo que cuelga de su path. */
      directory: z.boolean().default(false),
      /** El path es el valor por defecto: el servidor puede arrancar con otro. */
      default_path: z.boolean().default(false),
    }),
  ),
  clients: z.array(
    z.object({
      id: z.string().optional(),
      repo: z.string(),
      path: z.string(),
      line: z.number(),
      site_kind: z.string(),
      struct: z.string().nullable(),
      association: z.string().nullable(),
      binding: z.string(),
      confidence: z.number(),
      opens: z.string().optional(),
    }),
  ),
  /** Campos en orden de declaración: el orden es el contrato. */
  payload: z.array(
    z.object({
      schema: z.string(),
      defined_in: z.string(),
      conditional: z.boolean(),
      fields: z.array(z.object({ path: z.string(), type: z.string() })),
      copies: z.array(z.string()),
    }),
  ),
  waitfor: z.array(QnxWaitforSchema).default([]),
  image: z.array(QnxImageEntrySchema).default([]),
});
export type QnxHub = z.infer<typeof QnxHubSchema>;

/** One client send site returned by GET /api/workspaces/:id/qnx/impact. */
export const QnxImpactSiteSchema = z.object({
  repo: z.string(),
  file: z.string(),
  line: z.number(),
  id: z.string().nullable(),
  path: z.string(),
  binding: z.string(),
  confidence: z.number(),
  opens: z.string().optional(),
  headers_to_edit: z.array(z.string()).optional(),
});
export type QnxImpactSite = z.infer<typeof QnxImpactSiteSchema>;

/** Impact for a struct on a single QNX namespace path. */
export const QnxImpactPathGroupSchema = z.object({
  path: z.string(),
  service: z.string(),
  servers: z.array(z.string()),
  defined_in: z.string(),
  conditional: z.boolean(),
  own_copies: z.array(z.string()),
  rebuild: z.array(QnxImpactSiteSchema),
  edit_copy_then_rebuild: z.array(QnxImpactSiteSchema),
  definition_unknown: z.array(QnxImpactSiteSchema),
});
export type QnxImpactPathGroup = z.infer<typeof QnxImpactPathGroupSchema>;

/** Response for GET /api/workspaces/:id/qnx/impact. */
export const QnxImpactResponseSchema = z.object({
  struct: z.string(),
  defined_in: z.string(),
  fields: z.array(z.string()),
  rebuild: z.array(QnxImpactSiteSchema),
  edit_copy_then_rebuild: z.array(QnxImpactSiteSchema),
  definition_unknown: z.array(QnxImpactSiteSchema),
  paths: z.array(QnxImpactPathGroupSchema),
  unresolved_calls: z.number(),
  complete: z.boolean(),
  summary: z.string(),
});
export type QnxImpactResponse = z.infer<typeof QnxImpactResponseSchema>;

/** Response for GET /api/workspaces/:id/qnx/map. */
export const QnxMapResponseSchema = z.object({
  paths: z.array(QnxHubSchema),
  unresolved: z.array(QnxUnresolvedSchema),
  unresolved_calls: z.number(),
  complete: z.boolean(),
  summary: z.string(),
});
export type QnxMapResponse = z.infer<typeof QnxMapResponseSchema>;

/** Versionable snapshot of a workspace's QNX IPC contracts for Git tracking and release diffs. */
export const QnxSnapshotStructSchema = z.object({
  schema: z.string(),
  defined_in: z.string(),
  conditional: z.boolean(),
  fields: z.array(z.string()),
  layout_hash: z.string(),
  own_copies: z.array(z.string()),
});
export type QnxSnapshotStruct = z.infer<typeof QnxSnapshotStructSchema>;

export const QnxSnapshotPathSchema = z.object({
  path: z.string(),
  service: z.string(),
  servers: z.array(
    z.object({
      repo: z.string(),
      file: z.string(),
      line: z.number(),
      call: z.string(),
      directory: z.boolean(),
      default_path: z.boolean(),
    }),
  ),
  structs: z.array(QnxSnapshotStructSchema),
  clients: z.array(
    z.object({
      repo: z.string(),
      file: z.string(),
      line: z.number(),
      site_kind: z.string(),
      struct: z.string().nullable(),
      association: z.string().nullable(),
      binding: z.string(),
      confidence: z.number(),
      opens: z.string().optional(),
    }),
  ),
  waitfor: z.array(QnxWaitforSchema),
  image: z.array(QnxImageEntrySchema),
});
export type QnxSnapshotPath = z.infer<typeof QnxSnapshotPathSchema>;

export const QnxContractSnapshotSchema = z.object({
  schema_version: z.literal(1),
  workspace: z.object({
    id: z.string(),
    name: z.string(),
  }),
  repos: z.array(
    z.object({
      id: z.string(),
      uri: z.string(),
      sha: z.string().nullable(),
    }),
  ),
  paths: z.array(QnxSnapshotPathSchema),
  copied_headers: z.array(
    z.object({
      struct: z.string(),
      canonical_header: z.string(),
      copies: z.array(z.string()),
      paths: z.array(z.string()),
    }),
  ),
  unresolved: z.array(QnxUnresolvedSchema),
  unresolved_calls: z.number(),
  complete: z.boolean(),
  caveats: z.array(z.string()),
});
export type QnxContractSnapshot = z.infer<typeof QnxContractSnapshotSchema>;

/** Mermaid diagram export response for GET /api/workspaces/:id/qnx/export?format=mermaid. */
export const QnxMermaidExportSchema = z.object({
  format: z.literal('mermaid'),
  mermaid: z.string(),
  unresolved_calls: z.number(),
  complete: z.boolean(),
});
export type QnxMermaidExport = z.infer<typeof QnxMermaidExportSchema>;

/** Structural diff between a baseline QNX contract snapshot and the live engine. */
export const QnxSnapshotDiffSchema = z.object({
  added_paths: z.array(z.string()),
  removed_paths: z.array(z.string()),
  layout_changes: z.array(
    z.object({
      path: z.string(),
      struct: z.string(),
      defined_in: z.string(),
      old_hash: z.string(),
      new_hash: z.string(),
      fields_old: z.array(z.string()),
      fields_new: z.array(z.string()),
      own_copies: z.array(z.string()),
    }),
  ),
  added_structs: z.array(z.object({ path: z.string(), struct: z.string() })),
  removed_structs: z.array(z.object({ path: z.string(), struct: z.string() })),
  added_copies: z.array(z.object({ struct: z.string(), copy: z.string() })),
  removed_copies: z.array(z.object({ struct: z.string(), copy: z.string() })),
  unresolved_before: z.number(),
  unresolved_after: z.number(),
  complete: z.boolean(),
  summary: z.string(),
});
export type QnxSnapshotDiff = z.infer<typeof QnxSnapshotDiffSchema>;

/**
 * Hallazgo del motor. Admite los dos vocabularios vivos: el del diff
 * (`{kind, service, field}`) y el que consumen los helpers de investigator
 * (`{endpoint, impact}`). `kind` se normaliza a '' cuando falta; cuando la
 * divergencia de vocabulario se cierre, endurecer a requerido.
 */
export const AssessmentFindingSchema = z.object({
  kind: z.string().default(''),
  side: z.string().optional(),
  field: z.string().optional(),
  route: z.string().optional(),
  compat: z.string().optional(),
  service: z.string().optional(),
  endpoint: z.object({ key: z.string().optional(), service: z.string().optional() }).optional(),
  impact: z
    .object({
      class: z.string().optional(),
      reasons: z.union([z.array(z.string()), z.string()]).optional(),
    })
    .optional(),
  affected: z
    .array(
      z.object({
        service: z.string().optional(),
        class: z.string().optional(),
        consumer: z.string().optional(),
      }),
    )
    .optional(),
  qnx: QnxChangeSchema.optional().catch(undefined),
});
export type AssessmentFinding = z.infer<typeof AssessmentFindingSchema>;

export const CoverageRepoNoteSchema = z.object({ repo: z.string(), reason: z.string() });

export const PresentedCoverageSchema = z
  .object({
    complete: z.boolean().optional(),
    summary: z.string().optional(),
    scope: z
      .object({
        reviewed: z.array(z.string()).optional(),
        unreviewed: z.array(z.union([CoverageRepoNoteSchema, z.string()])).optional(),
        excluded: z.array(z.union([CoverageRepoNoteSchema, z.string()])).optional(),
      })
      .optional(),
  })
  .nullable();
export type PresentedCoverage = z.infer<typeof PresentedCoverageSchema>;

export const ReportEvidenceSchema = z.object({
  id: z.string(),
  viewId: z.string(),
  repo: z.string(),
  sha: z.string(),
  path: z.string(),
  range: z.unknown(),
  hash: z.string(),
});
export type ReportEvidence = z.infer<typeof ReportEvidenceSchema>;

export const AssessmentReportSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  inputDigest: z.string(),
  status: z.string(),
  baseId: z.string().nullable(),
  headId: z.string().nullable(),
  manifest: z.unknown(),
  findings: z.array(AssessmentFindingSchema),
  engine: z.unknown(),
  /** Impacto de código del PR (símbolos tocados y su alcance); ausente si no se pudo medir. */
  codeImpact: CodeImpactSchema.nullable().optional(),
  coverage: PresentedCoverageSchema,
  evidence: z.array(ReportEvidenceSchema),
  explanation: z.object({
    status: z.string(),
    revision: z.number().nullable(),
    model: z.string().nullable(),
    // Texto de la explicación (modelo + hechos compuestos por el backend) y los
    // hallazgos del motor que el modelo dejó sin explicar. Aditivos: un informe
    // sin modelo no los trae.
    narrative: z.string().nullable().optional(),
    unaddressed: z.array(z.string()).optional(),
  }),
  createdAt: z.number(),
  completedAt: z.number().nullable(),
});
export type AssessmentReport = z.infer<typeof AssessmentReportSchema>;

export const AssessmentSummarySchema = z.object({
  id: z.string(),
  orgId: z.string(),
  status: z.string(),
  inputDigest: z.string(),
  findingCount: z.number(),
  coverageComplete: z.boolean(),
  coverageSummary: z.string().nullable(),
  createdAt: z.number(),
  completedAt: z.number().nullable(),
});
export type AssessmentSummary = z.infer<typeof AssessmentSummarySchema>;

/** SHA ya resuelto por el flujo (7..40 hex) — mismo contrato que exige la API. */
export const ResolvedSha = z
  .string()
  .regex(/^[0-9a-fA-F]{7,64}$/, 'expected a resolved commit SHA');

const OptionalAssessmentFields = {
  configHash: z.string().min(1).max(256).optional(),
  excludeRepos: z.array(z.string().min(1)).optional(),
  idempotencyKey: z.string().min(1).max(256).optional(),
};

export const AssessmentRequestBody = z.union([
  z.object({
    prUrl: z.string().url(),
    orgId: z.string().min(1),
    ...OptionalAssessmentFields,
  }),
  z.object({
    repo: z.string().min(1),
    base: ResolvedSha,
    head: ResolvedSha,
    orgId: z.string().min(1),
    ...OptionalAssessmentFields,
  }),
]);
export type AssessmentRequestBody = z.infer<typeof AssessmentRequestBody>;
// Alias corto para el lado web.
export type AssessmentRequest = AssessmentRequestBody;

// Configuración de CI automática por workspace. `mode: off` es el default: un PR
// sólo se evalúa cuando alguien lo pide. `baseBranch` acota los PRs que disparan
// una evaluación (null = cualquier rama base). `reportComments` añade un comentario
// en el PR además del commit status (opt-in).
export const CiMode = z.enum(['off', 'on-open-and-update']);
export type CiMode = z.infer<typeof CiMode>;

export const WorkspaceCiSettings = z.object({
  mode: CiMode,
  baseBranch: z.string().min(1).nullable(),
  reportComments: z.boolean(),
});
export type WorkspaceCiSettings = z.infer<typeof WorkspaceCiSettings>;
