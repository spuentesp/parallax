import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const workspace = sqliteTable('workspace', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  lainUrl: text('lain_url'),
  createdAt: integer('created_at').notNull(),
});

export const repo = sqliteTable(
  'repo',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id),
    uri: text('uri').notNull(),
    sha: text('sha'),
    local: text('local'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    workspaceIdx: index('idx_repo_workspace').on(t.workspaceId),
    uriIdx: uniqueIndex('idx_repo_uri').on(t.workspaceId, t.uri),
  }),
);

export const assessment = sqliteTable(
  'assessment',
  {
    id: text('id').primaryKey(),
    inputDigest: text('input_digest').notNull(),
    status: text('status').notNull(),
    baseId: text('base_id'),
    headId: text('head_id'),
    manifestJson: text('manifest_json').notNull(),
    engineJson: text('engine_json'),
    coverageJson: text('coverage_json'),
    orgId: text('org_id')
      .notNull()
      .references(() => workspace.id),
    createdAt: integer('created_at').notNull(),
    completedAt: integer('completed_at'),
  },
  (t) => ({
    digestIdx: uniqueIndex('idx_assessment_digest').on(t.inputDigest),
    statusIdx: index('idx_assessment_status').on(t.status),
    orgIdx: index('idx_assessment_org').on(t.orgId),
  }),
);

export const explanation = sqliteTable('explanation', {
  id: text('id').primaryKey(),
  assessmentId: text('assessment_id')
    .notNull()
    .references(() => assessment.id),
  revision: integer('revision').notNull(),
  model: text('model').notNull(),
  status: text('status').notNull(),
  payload: text('payload'),
  createdAt: integer('created_at').notNull(),
});

export const evidence = sqliteTable(
  'evidence',
  {
    id: text('id').primaryKey(),
    assessmentId: text('assessment_id')
      .notNull()
      .references(() => assessment.id),
    viewId: text('view_id').notNull(),
    repo: text('repo').notNull(),
    sha: text('sha').notNull(),
    path: text('path').notNull(),
    rangeJson: text('range_json'),
    hash: text('hash').notNull(),
  },
  (t) => ({
    assessmentIdx: index('idx_evidence_assessment').on(t.assessmentId),
  }),
);

export const jobStep = sqliteTable('job_step', {
  assessmentId: text('assessment_id')
    .notNull()
    .references(() => assessment.id),
  step: text('step').notNull(),
  attempt: integer('attempt').notNull(),
  state: text('state').notNull(),
  artifactHash: text('artifact_hash'),
  updatedAt: integer('updated_at').notNull(),
});

export const event = sqliteTable('event', {
  assessmentId: text('assessment_id')
    .notNull()
    .references(() => assessment.id),
  seq: integer('seq').notNull(),
  type: text('type').notNull(),
  payload: text('payload'),
  createdAt: integer('created_at').notNull(),
});

export const publication = sqliteTable('publication', {
  assessmentId: text('assessment_id')
    .notNull()
    .references(() => assessment.id),
  target: text('target').notNull(),
  state: text('state').notNull(),
  marker: text('marker').notNull(),
  remoteId: text('remote_id'),
  updatedAt: integer('updated_at').notNull(),
});

export const workspaceCi = sqliteTable('workspace_ci', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => workspace.id),
  mode: text('mode').notNull().default('off'),
  baseBranch: text('base_branch'),
  reportComments: integer('report_comments', { mode: 'boolean' }).notNull().default(false),
  updatedAt: integer('updated_at').notNull(),
});

export const prReport = sqliteTable('pr_report', {
  assessmentId: text('assessment_id').primaryKey(),
  provider: text('provider').notNull().default('github'),
  workspaceId: text('workspace_id').notNull(),
  owner: text('owner').notNull(),
  repo: text('repo').notNull(),
  number: integer('number').notNull(),
  headSha: text('head_sha').notNull(),
  context: text('context').notNull(),
  createdAt: integer('created_at').notNull(),
  /** Cuándo se publicó el resultado final; null = pendiente (lo retoma el arranque). */
  reportedAt: integer('reported_at'),
});

export const gitlabWebhookInbox = sqliteTable('gitlab_webhook_inbox', {
  id: text('id').primaryKey(),
  url: text('url').notNull(),
  headSha: text('head_sha').notNull(),
  createdAt: integer('created_at').notNull(),
  completedAt: integer('completed_at'),
});

export const conversation = sqliteTable(
  'conversation',
  {
    id: text('id').primaryKey(),
    owner: text('owner').notNull(),
    workspaceId: text('workspace_id').notNull(),
    title: text('title').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => ({
    ownerIdx: index('idx_conversation_owner').on(t.owner, t.workspaceId, t.updatedAt),
  }),
);

export const turn = sqliteTable(
  'turn',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversation.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    question: text('question').notNull(),
    answer: text('answer').notNull(),
    status: text('status').notNull(),
    claimsJson: text('claims_json').notNull(),
    focusJson: text('focus_json'),
    /** Lo que se dibujó bajo la respuesta (roadmap, radio de impacto). */
    artifactJson: text('artifact_json'),
    /** Traza de la investigación (ver agent/trace-log.ts). */
    traceJson: text('trace_json'),
    model: text('model'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    seqIdx: uniqueIndex('idx_turn_seq').on(t.conversationId, t.seq),
  }),
);

// Human-written notes for a service, read from its Confluence page by the
// Jira/Confluence Forge app and stored here so hosts without Confluence context
// (the Bitbucket app) can still name who to talk to. `readAt` is when the page
// was read; a row is only overwritten by a strictly newer read.
export const serviceAnnotation = sqliteTable(
  'service_annotation',
  {
    orgId: text('org_id')
      .notNull()
      .references(() => workspace.id),
    service: text('service').notNull(),
    annotationsJson: text('annotations_json').notNull(),
    sourceUrl: text('source_url'),
    // The Atlassian site / cloud id the Jira/Confluence app runs on when it read the page.
    sourceSite: text('source_site'),
    readAt: integer('read_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.orgId, t.service] }) }),
);

export const looseEndAssessment = sqliteTable(
  'loose_end_assessment',
  {
    workspaceId: text('workspace_id').notNull(),
    caseId: text('case_id').notNull(),
    snippetHash: text('snippet_hash').notNull(),
    category: text('category').notNull(),
    reason: text('reason').notNull(),
    evidence: text('evidence'),
    model: text('model'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.workspaceId, t.caseId] }) }),
);
