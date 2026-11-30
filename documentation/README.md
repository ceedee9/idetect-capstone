# iDetect Documentation

This folder contains the current user, operations, and software-maintenance
references for the iDetect source repository.

## For office users and administrators

- [User manual](USER_MANUAL.md) — staff and mobile-app workflows.
- [Simple team guide](SIMPLE_TEAM_GUIDE.md) — plain-language system overview.
- [Deployment guide](DEPLOYMENT_GUIDE.md) — service setup and health checks.
  Confirm live provider settings with the current account owners.
- [Unified portal setup](UNIFIED_PORTAL_SETUP.md) — API URL configuration.

## For system maintainers

- [Local setup guide](LOCAL_SETUP_GUIDE.md) — development prerequisites.
- [Architecture](ARCHITECTURE.md) — application components and data flow.
- [Authority model](AUTHORITY_MODEL_AND_PERMISSION_MATRIX.md) — role and
  access boundaries.
- [Database dictionary](DATABASE_DICTIONARY.md) — schema reference. The API
  migration files are the schema source of truth.
- [Audit-log retention policy](AUDIT_LOG_RETENTION_POLICY.md) — retention and
  archive behavior.
- [OCR system](OCR_SYSTEM.md) and [ID validation criteria](ID_VALIDATION_CRITERIA_GUIDE.md)
  — verification pipeline references.
- [Offline process guide](OFFLINE_PROCESS_GUIDE.md) — offline and sync behavior.
- [Notifications guide](NOTIFICATIONS_GUIDE.md) — notification channels.
- [Technical diagrams](diagrams/idetect_erd.drawio) — database relationship
  reference.

Deployment details, provider names, domains, and API URLs in these documents
must be verified with the current service owners before operational use. This
repository does not contain production credentials or transfer ownership of
hosting, databases, storage, or domains.

Academic papers, assessment materials, project-planning documents, and
historical development notes are maintained separately from this software
documentation.
