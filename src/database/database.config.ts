import { fileURLToPath } from 'node:url';
import type { DataSourceOptions } from 'typeorm';
import type { DatabaseConfiguration } from '../config/configuration.js';
import {
  AiConversation,
  AiRun,
  AiMessage,
  AiRunStep,
  AiUsageDaily,
} from '../modules/ai/ai.entity.js';
import { BackgroundTaskEntity } from '../modules/tasks/background-task.entity.js';
import { ScheduledJobEntity } from '../modules/jobs/scheduled-job.entity.js';
import { ScheduledJobRunEntity } from '../modules/jobs/scheduled-job-run.entity.js';
import { CompletedWrite } from '../common/completed-write.entity.js';
import { RoleEntity } from '../modules/access/role.entity.js';
import { AuditLogEntity } from '../modules/audit/audit-log.entity.js';
import { DepartmentEntity } from '../modules/departments/department.entity.js';
import { DictItemEntity } from '../modules/dicts/dict-item.entity.js';
import { DictTypeEntity } from '../modules/dicts/dict-type.entity.js';
import { StoredFileEntity } from '../modules/files/stored-file.entity.js';
import { AnnouncementEntity } from '../modules/notifications/announcement.entity.js';
import { UserNotificationEntity } from '../modules/notifications/user-notification.entity.js';
import { SessionEntity } from '../modules/sessions/session.entity.js';
import { SystemSettingEntity } from '../modules/settings/system-setting.entity.js';
import { AccountFactor } from '../modules/identity/account-factor.entity.js';
import { UserEntity } from '../modules/users/user.entity.js';

type PostgresOptions = Extract<DataSourceOptions, { type: 'postgres' }>;

// AI modified: keep connection options explicit so only the reviewed settings reach TypeORM.
export function configureDatabase(
  database: DatabaseConfiguration,
): PostgresOptions {
  return {
    type: 'postgres',
    host: database.host,
    port: database.port,
    username: database.username,
    password: database.password,
    database: database.name,
    ssl: database.ssl,
    synchronize: false,
    migrationsRun: false,
    logging: false,
    connectTimeoutMS: 5000,
    extra: {
      max: 20,
      idleTimeoutMillis: 30_000,
    },
    ...databaseSchema(),
  };
}

// AI modified: each entry gets a fresh entity list, including the CLI that runs without Nest modules.
function databaseSchema() {
  return {
    entities: [
      AiConversation,
      AiRun,
      AiMessage,
      AiRunStep,
      AiUsageDaily,
      BackgroundTaskEntity,
      ScheduledJobEntity,
      ScheduledJobRunEntity,
      CompletedWrite,
      RoleEntity,
      SystemSettingEntity,
      UserEntity,
      AccountFactor,
      SessionEntity,
      AuditLogEntity,
      DepartmentEntity,
      DictTypeEntity,
      DictItemEntity,
      StoredFileEntity,
      AnnouncementEntity,
      UserNotificationEntity,
    ],
    migrations: [fileURLToPath(new URL('./migrations/*.js', import.meta.url))],
  };
}
