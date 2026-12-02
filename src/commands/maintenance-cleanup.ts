import { parseArgs } from 'node:util';
import { DataSource } from 'typeorm';
import { readConfiguration } from '../config/configuration.js';
import { configureDatabase } from '../database/database.config.js';
import { cleanExpiredRecords } from '../database/maintenance.js';

function retentionDays(raw: string, minimum: number): number {
  const days = Number(raw);
  if (
    !/^\d+$/.test(raw) ||
    !Number.isSafeInteger(days) ||
    days < minimum ||
    days > 365000
  )
    throw new Error(
      'Retention days must be a whole number between ' +
        minimum +
        ' and 365000.',
    );
  return days;
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== '--'),
    options: {
      'dry-run': { type: 'boolean', default: false },
      'sessions-days': { type: 'string', default: '7' },
      'writes-days': { type: 'string', default: '7' },
      'audit-days': { type: 'string', default: '0' },
    },
  });
  const policy = {
    dryRun: values['dry-run'],
    sessionsDays: retentionDays(values['sessions-days'], 1),
    writesDays: retentionDays(values['writes-days'], 1),
    auditDays: retentionDays(values['audit-days'], 0),
  };
  // AI modified: maintenance needs only database configuration and never starts the HTTP server.
  const config = readConfiguration({ entry: 'database' });
  const database = await new DataSource(
    configureDatabase(config.database),
  ).initialize();
  try {
    process.stdout.write(
      JSON.stringify(await cleanExpiredRecords(database, policy)) + '\n',
    );
  } finally {
    await database.destroy();
  }
}
main().catch((error: unknown) => {
  process.stderr.write(
    String(error instanceof Error ? error.message : error) + '\n',
  );
  process.exitCode = 1;
});
