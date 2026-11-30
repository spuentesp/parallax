-- Explanations written before the English-only change embed the coverage summary, so their stored
-- text (the narrative and any copy of the summary inside the payload) still carries its four Spanish
-- phrases. Translated in place, like 0015, instead of re-running the engine for every explanation.
-- "no revisados" goes before "revisados" so the longer phrase is not split.
UPDATE explanation
SET payload = replace(replace(replace(replace(replace(
    payload,
    'la cobertura está incompleta: un resultado vacío no autoriza a concluir ausencia de impacto',
    'coverage is incomplete: an empty result does not prove there is no impact'),
    'cobertura completa', 'coverage is complete'),
    'no revisados: ', 'not reviewed: '),
    'revisados: ', 'reviewed: '),
    '(ninguno)', '(none)')
WHERE payload IS NOT NULL
  AND (payload LIKE '%revisados: %' OR payload LIKE '%cobertura%');
