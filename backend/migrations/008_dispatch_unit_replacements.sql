ALTER TABLE dispatch_route_proposal
  ADD COLUMN IF NOT EXISTS proposal_type TEXT NOT NULL DEFAULT 'Route change',
  ADD COLUMN IF NOT EXISTS replacement_unit_id INTEGER REFERENCES rescue_unit(unit_id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'dispatch_route_proposal_type_check'
      AND conrelid = 'dispatch_route_proposal'::regclass
  ) THEN
    ALTER TABLE dispatch_route_proposal
      ADD CONSTRAINT dispatch_route_proposal_type_check
      CHECK (proposal_type IN ('Route change', 'Unit replacement'));
  END IF;
END $$;
