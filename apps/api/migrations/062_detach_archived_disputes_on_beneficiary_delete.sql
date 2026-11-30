ALTER TABLE disputes
  ADD COLUMN IF NOT EXISTS beneficiary_type beneficiary_type;

UPDATE disputes d
   SET beneficiary_type = b.beneficiary_type
  FROM beneficiary_accounts ba
  JOIN beneficiaries b ON b.id = ba.beneficiary_id
 WHERE ba.id = d.beneficiary_account_id
   AND d.beneficiary_type IS NULL;

ALTER TABLE disputes
  ALTER COLUMN beneficiary_type SET NOT NULL,
  ALTER COLUMN beneficiary_account_id DROP NOT NULL;

ALTER TABLE disputes
  DROP CONSTRAINT IF EXISTS disputes_beneficiary_account_id_fkey;

ALTER TABLE disputes
  ADD CONSTRAINT disputes_beneficiary_account_id_fkey
  FOREIGN KEY (beneficiary_account_id)
  REFERENCES beneficiary_accounts(id)
  ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_disputes_beneficiary_type
  ON disputes(beneficiary_type);

CREATE OR REPLACE FUNCTION snapshot_dispute_beneficiary_type()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.beneficiary_account_id IS NOT NULL THEN
    SELECT b.beneficiary_type
      INTO NEW.beneficiary_type
      FROM beneficiary_accounts ba
      JOIN beneficiaries b ON b.id = ba.beneficiary_id
     WHERE ba.id = NEW.beneficiary_account_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_snapshot_dispute_beneficiary_type ON disputes;
CREATE TRIGGER trg_snapshot_dispute_beneficiary_type
  BEFORE INSERT OR UPDATE OF beneficiary_account_id ON disputes
  FOR EACH ROW EXECUTE FUNCTION snapshot_dispute_beneficiary_type();

CREATE OR REPLACE FUNCTION prevent_delete_with_unarchived_disputes()
RETURNS TRIGGER AS $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM disputes
     WHERE beneficiary_account_id = OLD.id
       AND archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot delete a beneficiary account while an unarchived dispute exists'
      USING ERRCODE = '23503',
            CONSTRAINT = 'disputes_beneficiary_account_id_fkey';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_delete_with_unarchived_disputes
  ON beneficiary_accounts;
CREATE TRIGGER trg_prevent_delete_with_unarchived_disputes
  BEFORE DELETE ON beneficiary_accounts
  FOR EACH ROW EXECUTE FUNCTION prevent_delete_with_unarchived_disputes();
