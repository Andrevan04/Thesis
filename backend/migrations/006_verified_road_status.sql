ALTER TABLE road_edge
ALTER COLUMN is_passable DROP NOT NULL,
ALTER COLUMN is_passable DROP DEFAULT;

CREATE INDEX IF NOT EXISTS road_report_pending_idx
ON road_report (received_at DESC)
WHERE verification_status = 'Pending verification';
