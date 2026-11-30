-- Archive terminal disputes without deleting their history or supporting files.
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'dispute_archived';

ALTER TABLE disputes
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_by UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_disputes_archived_at
  ON disputes(archived_at)
  WHERE archived_at IS NOT NULL;

COMMENT ON COLUMN disputes.archived_at IS
  'When staff archived this resolved or rejected dispute; the record remains retained.';
COMMENT ON COLUMN disputes.archived_by IS
  'Staff member who archived this dispute.';
