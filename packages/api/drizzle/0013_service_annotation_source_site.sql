-- The Atlassian site / cloud id the Jira/Confluence app runs on when it read the
-- page, so consumers can tell which site an annotation came from.
ALTER TABLE service_annotation ADD COLUMN source_site TEXT;
