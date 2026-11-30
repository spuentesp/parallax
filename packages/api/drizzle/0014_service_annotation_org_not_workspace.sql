-- Annotations belong to the calling token's organization, which is not necessarily a workspace
-- (production tokens use the org "demo"; the workspaces are ws_cluster_a and ws_cluster_b).
-- The foreign key to workspace(id) made every write fail there. SQLite cannot drop a constraint in
-- place, so the table is rebuilt without it, keeping its rows.
CREATE TABLE service_annotation_new (
  org_id TEXT NOT NULL,
  service TEXT NOT NULL,
  annotations_json TEXT NOT NULL,
  source_url TEXT,
  read_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  source_site TEXT,
  PRIMARY KEY (org_id, service)
);
INSERT INTO service_annotation_new (org_id, service, annotations_json, source_url, read_at, updated_at, source_site)
  SELECT org_id, service, annotations_json, source_url, read_at, updated_at, source_site FROM service_annotation;
DROP TABLE service_annotation;
ALTER TABLE service_annotation_new RENAME TO service_annotation;
