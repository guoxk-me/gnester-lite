import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

function fixture(t) {
  // AI modified: compile the generated project against the installed dependencies without copying .env.
  mkdirSync('.test-dist', { recursive: true });
  const cwd = mkdtempSync(resolve('.test-dist/template-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const path = (file) => join(cwd, file);
  for (const file of [
    'src',
    'examples/projects',
    'scripts/check-boundaries.mjs',
    'config/default.yaml',
    '.env.example',
    '.prettierrc',
    'package.json',
    'tsconfig.json',
    'tsconfig.build.json',
    'compose.yaml',
    'compose.prod.yaml',
  ])
    cpSync(file, path(file), { recursive: true });
  const run = (...args) =>
    spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  const cli = (...args) => run(resolve('scripts/template.mjs'), ...args);
  const read = (file) => readFileSync(path(file), 'utf8');
  return { path, cli, run, read };
}

test('project initialization previews by default and preserves local overrides', (t) => {
  const { path, cli, read } = fixture(t);
  const args = [
    'init',
    '--',
    '--name',
    'demo-portal',
    '--db-name',
    'portal_test',
    '--port',
    '3199',
  ];
  writeFileSync(path('.env'), 'PORT=3010\n');
  const before = read('config/default.yaml');
  assert.match(cli(...args).stdout, /Preview only/);
  assert.equal(read('config/default.yaml'), before);
  const applied = cli(...args, '--apply');
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(JSON.parse(read('package.json')).name, 'demo-portal-server');
  assert.equal(parse(read('compose.yaml')).name, 'demo-portal');
  assert.equal(parse(read('compose.prod.yaml')).name, 'demo-portal-prod');
  const config = parse(read('config/default.yaml'));
  assert.equal(config.database.name, 'portal_test');
  assert.equal(config.http.port, 3199);
  assert.match(read('.env.example'), /^PORT=3199$/m);
  assert.match(read('.env.example'), /^DATABASE_NAME=portal_test$/m);
  assert.equal(read('.env'), 'PORT=3010\n');
  assert.match(cli(...args, '--apply').stdout, /Already initialized/);
});

const feature = [
  'module',
  '--name',
  'fixture-notes',
  '--subject',
  'FixtureNote',
  '--label',
  "Team's notes",
];
const folder = 'src/modules/fixture-notes';
test('generates a registered CRUD with a matching permission, table and migration', (t) => {
  const { cli, read, path, run } = fixture(t);
  const app = read('src/app.module.ts');
  assert.match(cli(...feature, '--dry-run').stdout, /Preview only/);
  assert.equal(read('src/app.module.ts'), app);
  assert.equal(existsSync(path(folder)), false);
  const applied = cli(...feature, '--apply');
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(read('src/app.module.ts'), /FixtureNotesModule,/);
  assert.match(read('src/database/database.config.ts'), /FixtureNoteEntity,/);
  assert.match(
    read('src/modules/access/access.types.ts'),
    /manage:FixtureNote/,
  );
  assert.match(
    read(folder + '/fixture-notes.controller.ts'),
    /@RequirePermission\('manage', 'FixtureNote'\)/,
  );
  assert.match(
    read(folder + '/fixture-notes.entity.ts'),
    /name: 'fixture_notes'/,
  );
  const migrations = 'src/database/migrations';
  const migration = readdirSync(path(migrations)).find((file) =>
    file.endsWith('-CreateFixtureNotesTable.ts'),
  );
  assert.match(migration, /^\d{13}-/);
  const sql = read(migrations + '/' + migration);
  assert.match(sql, /CREATE TABLE "fixture_notes"/);
  assert.match(sql, /DROP TABLE "fixture_notes"/);
  const compile = run(resolve('node_modules/typescript/bin/tsc'), '--noEmit');
  assert.equal(compile.status, 0, compile.stdout + compile.stderr);
  // AI modified: resolve request references, since a regenerated snapshot can hide a DTO collision.
  const compiled = run(
    resolve('node_modules/typescript/bin/tsc'),
    '-p',
    'tsconfig.build.json',
  );
  assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
  const exported = run(
    'dist/commands/openapi-export.js',
    '--out',
    'generated.json',
  );
  assert.equal(exported.status, 0, exported.stderr);
  const { paths, components } = JSON.parse(read('generated.json'));
  for (const [route, method, model, fields] of [
    [
      '/api/fixture-notes',
      'post',
      'CreateFixtureNoteDto',
      ['enabled', 'title'],
    ],
    [
      '/api/fixture-notes/{id}',
      'patch',
      'UpdateFixtureNoteDto',
      ['enabled', 'title'],
    ],
    [
      '/api/auth/profile',
      'patch',
      'UpdateProfileDto',
      ['avatarUrl', 'displayName', 'email'],
    ],
  ]) {
    const body =
      paths[route][method].requestBody.content['application/json'].schema;
    assert.equal(body.$ref, '#/components/schemas/' + model);
    assert.deepEqual(
      Object.keys(components.schemas[model].properties).sort(),
      fields,
    );
  }
  const boundaries = run('scripts/check-boundaries.mjs');
  assert.equal(boundaries.status, 0, boundaries.stdout + boundaries.stderr);
  assert.match(cli(...feature, '--apply').stderr, /already exists/);
  assert.match(
    cli(
      'module',
      '--name',
      'different-name',
      '--subject',
      'FixtureNote',
      '--apply',
    ).stderr,
    /Subject or entity already exists/,
  );
  assert.equal(existsSync(path('src/modules/different-name')), false);
});

test('names used elsewhere in the boundary checker still register their own modules', (t) => {
  const { cli, run, read } = fixture(t);
  for (const name of ['process', 'env', 'src', 'test']) {
    const subject = name[0].toUpperCase() + name.slice(1) + 'Entry';
    const generated = cli(
      'module',
      '--name',
      name,
      '--subject',
      subject,
      '--apply',
    );
    assert.equal(generated.status, 0, generated.stderr);
    assert.ok(
      read('scripts/check-boundaries.mjs').includes(
        `'src/modules/${name}/${name}.entity.ts'`,
      ),
    );
  }
  const boundaries = run('scripts/check-boundaries.mjs');
  assert.equal(boundaries.status, 0, boundaries.stdout + boundaries.stderr);
});

test('invalid options and changed registration points fail before writing', (t) => {
  const { cli, path, read } = fixture(t);
  const app = read('src/app.module.ts');
  for (const args of [
    ['init', '--name', 'demo', '--port', '70000'],
    ['init', '--name', 'demo', '--db-name', '../test'],
    ['module', '--name', '../demo', '--subject', 'Example'],
    ['module', '--name', 'fixture-notes', '--subject', "Bad'Name"],
    [...feature, '--dry-run'],
  ])
    assert.notEqual(cli(...args, '--apply').status, 0);
  assert.match(
    cli('module', '--name', 'admin', '--subject', 'NewAdmin', '--apply').stderr,
    /Module or route already exists/,
  );
  assert.match(
    cli(
      'module',
      '--name',
      'background-tasks',
      '--subject',
      'TaskEntry',
      '--apply',
    ).stderr,
    /Table already exists/,
  );
  // AI modified: reject collisions in both preview and apply, including disabled feature DTOs.
  for (const [name, subject, problem] of [
    ['profiles', 'Profile', /UpdateProfileDto/],
    ['notification-archive', 'Notification', /NotificationDto/],
    ['type-orm', 'Library', /TypeOrmModule/],
  ]) {
    for (const flag of ['--dry-run', '--apply']) {
      const rejected = cli(
        'module',
        '--name',
        name,
        '--subject',
        subject,
        flag,
      );
      assert.notEqual(rejected.status, 0);
      assert.match(rejected.stderr, problem);
      assert.equal(existsSync(path('src/modules/' + name)), false);
    }
  }
  writeFileSync(path('scripts/check-boundaries.mjs'), '// custom checks\n');
  assert.match(
    cli(...feature, '--apply').stderr,
    /Expected one template marker/,
  );
  assert.equal(read('src/app.module.ts'), app);
  assert.equal(existsSync(path(folder)), false);
});
