import { fileURLToPath } from 'node:url';
import { readConfiguration } from '../../src/config/configuration.js';

// AI modified: tests use a declared local fixture, never .env or ordinary DATABASE_* variables.
export function testConfiguration(databaseName = 'gnester_lite_http_test') {
  return readConfiguration({
    entry: 'http',
    rootDirectory: fileURLToPath(new URL('../../', import.meta.url)),
    variables: {
      NODE_ENV: 'test',
      // AI modified: the contract suite covers all features even when local defaults select core.
      APP_EXTENSIONS: 'all',
      AUTHENTICATOR_KEY: '01'.repeat(32),
      HOST: '127.0.0.1',
      PORT: '3000',
      DATABASE_HOST: '127.0.0.1',
      DATABASE_PORT: process.env.TEST_DATABASE_PORT ?? '15432',
      DATABASE_NAME: databaseName,
      DATABASE_USERNAME: process.env.TEST_DATABASE_USERNAME ?? 'gnester_lite',
      DATABASE_PASSWORD:
        process.env.TEST_DATABASE_PASSWORD ?? 'gnester_lite_local',
      DATABASE_SSL: 'false',
    },
  });
}
