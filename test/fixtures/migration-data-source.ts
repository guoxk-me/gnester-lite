import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';
import { configureDatabase } from '../../src/database/database.config.js';
import { testConfiguration } from './configuration.js';
import { MigrationProbe } from './migration-probe.js';

const databaseName = process.env.GNESTER_TEST_DATABASE ?? '';
// AI modified: migration fixtures only accept the disposable database assigned by their parent test.
if (!/^gnester_lite_test_[a-f0-9]{16}$/.test(databaseName)) {
  throw new Error(
    'Migration fixture requires a disposable gnester-lite test database',
  );
}
export default new DataSource({
  ...configureDatabase(testConfiguration(databaseName).database),
  entities: [MigrationProbe],
  migrations: [
    fileURLToPath(new URL('../generated-migrations/*.js', import.meta.url)),
  ],
});
