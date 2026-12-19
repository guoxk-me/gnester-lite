import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { format, resolveConfig } from 'prettier';
import { parseDocument } from 'yaml';
import { planModule } from './module-registration.mjs';

const command = process.argv[2];
const isInit = command === 'init';
const usage = isInit
  ? 'pnpm init:project -- --name my-admin [--db-name my_admin] [--port 3100] [--dry-run | --apply]'
  : 'pnpm gen:module -- --name projects --subject Project [--label 项目] [--dry-run | --apply]';

const changes = new Map();
const read = (file) => readFileSync(file, 'utf8');

function replaceOnce(source, pattern, replacement) {
  if (source.split(pattern).length !== 2)
    throw Error('Expected one template marker: ' + pattern);
  return source.replace(pattern, () => replacement);
}

function revise(file, edit) {
  const before = read(file);
  const after = edit(before);
  if (before !== after) changes.set(file, { before, after });
}

function initialize({ name, port, 'db-name': database }) {
  if (
    port !== undefined &&
    (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535)
  )
    throw Error('Invalid --port');
  if (database !== undefined && !/^[a-z_][a-z0-9_]{0,62}$/.test(database))
    throw Error('Invalid --db-name');

  revise(
    'package.json',
    (source) =>
      JSON.stringify(
        { ...JSON.parse(source), name: name + '-server' },
        null,
        2,
      ) + '\n',
  );
  for (const [file, suffix] of [
    ['compose.yaml', ''],
    ['compose.prod.yaml', '-prod'],
  ])
    revise(file, (source) =>
      replaceOnce(source, /^name: .+$/m, "name: '" + name + suffix + "'"),
    );

  // AI modified: keep the local Compose example and Nest defaults aligned without touching real credentials.
  if (port || database) {
    revise('config/default.yaml', (source) => {
      const config = parseDocument(source);
      if (config.errors.length) throw Error('Invalid config/default.yaml');
      if (database) config.setIn(['database', 'name'], database);
      if (port) config.setIn(['http', 'port'], Number(port));
      return config.toString({ lineWidth: 0 });
    });
    revise('.env.example', (source) => {
      if (database)
        source = replaceOnce(
          source,
          /^DATABASE_NAME=.+$/m,
          'DATABASE_NAME=' + database,
        );
      if (port) source = replaceOnce(source, /^PORT=\d+$/m, 'PORT=' + port);
      return source;
    });
  }
}

function generateModule({ name, subject, label = subject }) {
  if (
    !/^[A-Z][A-Za-z0-9]{0,44}$/.test(subject ?? '') ||
    !label?.trim() ||
    label.length > 80 ||
    /[\p{Cc}]/u.test(label)
  )
    throw Error('Invalid --subject or --label. ' + usage);
  // AI modified: share collision checks and registry updates with both frontend generators.
  const plan = planModule(process.cwd(), { name, subject, label });
  const { model, table, folder, timestamp } = plan;
  const migrations = 'src/database/migrations';
  const migration = 'Create' + model + 'Table';
  // AI modified: the checked example is the generator source. Replace names in a single pass.
  const templates = [
    'create-projects.ts',
    'projects.controller.ts',
    'projects.dto.ts',
    'projects.entity.ts',
    'projects.module.ts',
    'projects.schemas.ts',
    'projects.schemas.spec.ts',
    'projects.service.ts',
  ];
  for (const file of templates) {
    const isMigration = file === 'create-projects.ts';
    const path = isMigration
      ? migrations + '/' + timestamp + '-' + migration + '.ts'
      : folder + '/' + file.replace('projects.', name + '.');
    const after = read('examples/projects/' + file)
      .replaceAll('../../src/', '../../')
      .replace(/CreateProjectsTable|Projects|Project|projects/g, (token) => {
        if (token === 'CreateProjectsTable') return migration + timestamp;
        if (token === 'Projects') return model;
        if (token === 'Project') return subject;
        return isMigration || file === 'projects.entity.ts' ? table : name;
      });
    changes.set(path, { after });
  }

  for (const [file, edit] of plan.changes) changes.set(file, edit);
}

async function run() {
  const string = { type: 'string' };
  const boolean = { type: 'boolean' };
  const { values } = parseArgs({
    args: process.argv.slice(process.argv[3] === '--' ? 4 : 3),
    options: {
      name: string,
      'dry-run': boolean,
      apply: boolean,
      help: boolean,
      ...(isInit
        ? { port: string, 'db-name': string }
        : { subject: string, label: string }),
    },
  });
  if (values.help)
    return console.log(
      usage + '\nPreview by default. Only --apply writes files.',
    );
  if (
    !['init', 'module'].includes(command) ||
    !/^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/.test(values.name ?? '') ||
    values.name.length > 45 ||
    (values.apply && values['dry-run'])
  )
    throw Error(usage);
  if (isInit) initialize(values);
  else generateModule(values);

  // AI modified: preview validates the same registration edits and source formatting as apply.
  const style = await resolveConfig('package.json');
  for (const [file, change] of changes) {
    const parent =
      change.before === undefined && file.startsWith('src/modules/')
        ? 'src/modules'
        : dirname(file);
    if (
      realpathSync(parent) !== resolve(parent) ||
      (change.before !== undefined && !lstatSync(file).isFile())
    )
      throw Error('Expected a regular project path: ' + file);
    if (/\.(ts|mjs)$/.test(file))
      change.after = await format(change.after, { ...style, filepath: file });
    console.log((change.before === undefined ? 'create ' : 'update ') + file);
  }
  if (!changes.size) return console.log('Already initialized.');
  if (!values.apply)
    return console.log('Preview only. Repeat with --apply to write files.');

  const written = [];
  const folder = 'src/modules/' + values.name;
  if (!isInit) mkdirSync(folder);
  try {
    for (const [file, { before, after }] of changes) {
      if (before !== undefined && read(file) !== before)
        throw Error('File changed: ' + file);
      writeFileSync(file, after, { flag: before === undefined ? 'wx' : 'w' });
      written.push(file);
    }
  } catch (error) {
    for (const file of written.reverse()) {
      const { before } = changes.get(file);
      if (before === undefined) unlinkSync(file);
      else writeFileSync(file, before);
    }
    if (!isInit) rmdirSync(folder);
    throw error;
  }
  console.log(
    isInit
      ? 'Done. Existing .env files are unchanged. Check local overrides before starting.'
      : 'Done. Review the migration and permissions, then run pnpm openapi:export. No database was changed.',
  );
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
