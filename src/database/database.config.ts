import { fileURLToPath } from 'node:url';
import type { DataSourceOptions } from 'typeorm';
import type { DatabaseConfiguration } from '../config/configuration.js';
import { RoleEntity } from '../modules/access/role.entity.js';
import { AuditLogEntity } from '../modules/audit/audit-log.entity.js';
import { SessionEntity } from '../modules/sessions/session.entity.js';
import { UserEntity } from '../modules/users/user.entity.js';

// AI modified: options assembly is pure; entry points own reading and validating configuration.
export function configureDatabase(
  database: DatabaseConfiguration,
): Extract<DataSourceOptions, { type: 'postgres' }> {
  return {
    type: 'postgres',
    host: database.host,
    port: database.port,
    username: database.username,
    password: database.password,
    database: database.name,
    ssl: database.ssl,
    entities: [RoleEntity, UserEntity, SessionEntity, AuditLogEntity],
    migrations: [fileURLToPath(new URL('./migrations/*.js', import.meta.url))],
    synchronize: false,
    migrationsRun: false,
    logging: false,
    connectTimeoutMS: 5000,
  };
}
