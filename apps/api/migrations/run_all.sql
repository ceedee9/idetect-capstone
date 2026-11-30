-- ============================================================
-- iDetect — Run All Migrations
-- Execute this file to build the full database schema from scratch.
-- Usage: psql -U postgres -d idetect -f database/migrations/run_all.sql
-- ============================================================

-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

\echo '>>> Running migration 001: users'
\i 001_create_users.sql

\echo '>>> Running migration 002: establishments'
\i 002_create_establishments.sql

\echo '>>> Running migration 003: beneficiaries'
\i 003_create_beneficiaries.sql

\echo '>>> Running migration 004: beneficiary_accounts'
\i 004_create_beneficiary_accounts.sql

\echo '>>> Running migration 005: verification_logs'
\i 005_create_verification_logs.sql

\echo '>>> Running migration 006: fraud_flags'
\i 006_create_fraud_flags.sql

\echo '>>> Running migration 007: disputes'
\i 007_create_disputes.sql

\echo '>>> Running migration 008: notifications'
\i 008_create_notifications.sql

\echo '>>> Running migration 009: audit_logs'
\i 009_create_audit_logs.sql

\echo '>>> Running migration 010: add PIN to beneficiary_accounts'
\i 010_add_pin_to_beneficiary_accounts.sql

\echo '>>> Running migration 011: add disability_type to beneficiaries'
\i 011_add_disability_type.sql

\echo '>>> Running migration 012: add staff audit actions'
\i 012_add_staff_audit_actions.sql

\echo '>>> Running migration 016: add login lockout columns'
\i 016_add_login_lockout.sql

\echo '>>> Running migration 017: add missing audit actions'
\i 017_add_missing_audit_actions.sql

\echo '>>> Running migration 018: establishment permit expiry + password reset OTP'
\i 018_establishment_permit_and_reset.sql

\echo '>>> Running migration 020: add establishment_bulk_import audit action'
\i 020_add_establishment_bulk_import.sql

\echo '>>> Running migration 021: cross-validation columns + normalized ID index'
\i 021_cross_validation_and_normalization.sql

\echo '>>> Running migration 022: staff_alerts table'
\i 022_staff_alerts.sql

\echo '>>> Running migration 023: unique person index (full_name + birthdate + type)'
\i 023_unique_person_index.sql

\echo '>>> Running migration 024: add contact fields to beneficiaries'
\i 024_add_beneficiary_contact_fields.sql

\echo '>>> Running migration 025: partial unique person index (exclude revoked)'
\i 025_partial_unique_person_index.sql

\echo '>>> Running migration 026: verification_logs + audit_logs immutability rules'
\i 026_verification_logs_immutability.sql

\echo '>>> Running migration 030: beneficiary deletion audit action'
\i 030_add_beneficiary_deleted_audit_action.sql

\echo '>>> Running migration 031: allow beneficiary FK cleanup in immutable verification logs'
\i 031_allow_beneficiary_fk_cleanup_in_verification_logs.sql

\echo '>>> Running migration 032: preserve immutable logs on beneficiary deletion'
\i 032_preserve_immutable_logs_on_beneficiary_delete.sql

\echo '>>> Running migration 034: add other dispute type'
\i 034_add_other_dispute_type.sql

\echo '>>> Running migration 035: add reference numbers'
\i 035_add_reference_numbers.sql

\echo '>>> Running migration 036: add verification log reference numbers'
\i 036_add_verification_reference_numbers.sql

\echo '>>> Running migration 041: beneficiary suspension dates'
\i 041_add_beneficiary_suspension_dates.sql

\echo '>>> Running migration 042: establishment users'
\i 042_add_establishment_users.sql

\echo '>>> Running migration 043: flag deleted audit action'
\i 043_add_flag_deleted_audit_action.sql

\echo '>>> Running migration 044: establishment user audit actions'
\i 044_add_establishment_user_audit_actions.sql

\echo '>>> Running migration 045: establishment user invitations'
\i 045_add_establishment_user_invitations.sql

\echo '>>> Running migration 046: establishment invitation audit actions'
\i 046_add_establishment_invitation_audit_actions.sql

\echo '>>> Running migration 061: archive disputes'
\i 061_add_dispute_archive.sql

\echo '>>> Running migration 062: detach archived disputes on beneficiary deletion'
\i 062_detach_archived_disputes_on_beneficiary_delete.sql

\echo ''
\echo '=== iDetect schema ready ==='
