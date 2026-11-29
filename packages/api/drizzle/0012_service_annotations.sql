-- Anotaciones de servicios (owner, criticality, ...) leídas de la página de
-- Confluence de cada servicio por la app Jira/Confluence y enviadas aquí.
-- `read_at` es cuándo se leyó la página: una fila sólo se sobrescribe con una
-- lectura más nueva (read_at estrictamente mayor), nunca con una más vieja.
CREATE TABLE IF NOT EXISTS service_annotation (
  org_id TEXT NOT NULL REFERENCES workspace(id),
  service TEXT NOT NULL,
  annotations_json TEXT NOT NULL,
  source_url TEXT,
  read_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (org_id, service)
);
