# iDetect

iDetect is an OCR-assisted discount ID verification system for participating
food-service establishments in Valenzuela City. It includes a staff web
portal, an API, and Flutter mobile applications for establishment staff and
beneficiaries.

## Repository

The source repository is:

<https://github.com/ceedee9/idetect-capstone>

The latest source on `main` is not, by itself, confirmation of which revision
is currently deployed. Confirm the live revision and service ownership with
the current hosting administrators before making operational decisions.

## Main components

| Path | Contents |
| --- | --- |
| `apps/web/` | Unified staff web portal for BPLO, OSCA, and PDAO |
| `apps/api/` | Node.js/Express API, database migrations, and API tests |
| `lib/` | Flutter establishment/client application |
| `apps/beneficiary/` | Flutter beneficiary application |
| `database/` | Database reference material and migrations |
| `documentation/` | Current user, deployment, database, and software-maintenance references |

Earlier per-office web portals are retained under `archive/legacy-web-portals/`
for reference; they are not the unified staff portal.

## Start with the documentation

- [User manual](documentation/USER_MANUAL.md) — user roles and workflows.
- [Deployment guide](documentation/DEPLOYMENT_GUIDE.md) — technical setup and
  health checks. Verify provider-specific settings with their owners.
- [Authority and permission matrix](documentation/AUTHORITY_MODEL_AND_PERMISSION_MATRIX.md)
  — role boundaries.
- [Database dictionary](documentation/DATABASE_DICTIONARY.md) — schema
  reference.

## Important handover limits

- This repository contains source code and documentation; it does not transfer
  hosting accounts, the production database, file storage, domains, or service
  credentials.
- Do not commit passwords, API keys, private signing keys, database exports, or
  personal data. Configure environment variables in the approved service
  secret manager.
- Do not use the development seed data or local builds with real personal data.
- The mobile applications require an API URL at build time. Confirm the
  approved API endpoint and mobile distribution process before building or
  sharing an app package.
- The organization should accept operational ownership and assign technical
  and service owners before production access or data is transferred.

For a system turnover, share this repository with authorized recipients and
agree on the specific source revision being reviewed. A GitHub link alone is
not a completed operational handover.
