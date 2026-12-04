# Changelog

## [1.0.0] — 2026-12-04

### Added

- Tagged releases publish the OpenAPI snapshot and a container image built from the production Dockerfile.
- Four built-in scheduled maintenance jobs with UTC cron, PostgreSQL advisory locks, audited manual triggers and execution history.
- NestJS API backed by PostgreSQL and TypeORM migrations, validated configuration, structured logs, graceful shutdown and health endpoints.
- Cookie sessions with idle expiry, password changes, administrator recovery, role permissions, department-level data scope, login protection and audit logging.
- User and dictionary imports, file storage on local volumes or S3-compatible services, announcements, notification streams, dashboard statistics and system monitoring.
- OpenAPI snapshots, production Docker Compose, retention cleanup, HTTPS proxy examples and backup/restore instructions.

### Changed

- Centralized request parsing and typed business error codes. Type-aware lint, module boundary checks and PostgreSQL integration tests are part of release verification.
- The OpenAPI document advertises version 1.0.0.
