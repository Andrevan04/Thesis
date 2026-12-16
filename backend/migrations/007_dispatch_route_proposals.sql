CREATE TABLE IF NOT EXISTS dispatch_route_proposal (
  proposal_id BIGSERIAL PRIMARY KEY,
  dispatch_id INTEGER NOT NULL REFERENCES dispatch(dispatch_id) ON DELETE CASCADE,
  proposed_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  node_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  edge_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_distance DOUBLE PRECISION,
  route_status TEXT NOT NULL CHECK (route_status IN ('Active', 'Unreachable')),
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Confirmed', 'Cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  resolved_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS dispatch_route_proposal_one_pending_idx
ON dispatch_route_proposal (dispatch_id)
WHERE status = 'Pending';
