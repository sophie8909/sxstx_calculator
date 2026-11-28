CREATE INDEX IF NOT EXISTS upgrade_reports_season_created
  ON upgrade_reports (json_extract(payload, '$.season'), created_at)
  WHERE json_valid(payload);
