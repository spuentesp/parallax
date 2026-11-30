-- Stored coverage summaries were written in Spanish before the English-only change (PR #25), and the
-- explanation, the Jira panel, the MCP tools and PR comments read them back from coverage_json. The
-- summary is built from four fixed phrases, so it is translated in place. "no revisados" goes before
-- "revisados" so the longer phrase is not split.
UPDATE assessment
SET coverage_json = json_set(
  coverage_json,
  '$.summary',
  replace(replace(replace(replace(replace(
    json_extract(coverage_json, '$.summary'),
    'la cobertura está incompleta: un resultado vacío no autoriza a concluir ausencia de impacto',
    'coverage is incomplete: an empty result does not prove there is no impact'),
    'cobertura completa', 'coverage is complete'),
    'no revisados: ', 'not reviewed: '),
    'revisados: ', 'reviewed: '),
    '(ninguno)', '(none)')
)
WHERE coverage_json IS NOT NULL
  AND json_valid(coverage_json)
  AND json_extract(coverage_json, '$.summary') IS NOT NULL;
