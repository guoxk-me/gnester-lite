import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { checkBoundaries } from './check-boundaries.mjs';

function inspect(files, entities) {
  const root = mkdtempSync(join(tmpdir(), 'gnester-boundary-'));
  try {
    writeFileSync(
      join(root, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          paths: { '@/*': ['./src/*'] },
        },
      }),
    );
    for (const [path, source] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), source);
    }
    return checkBoundaries(root, entities);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
test('allows identity to use a declared leaf service', () => {
  assert.deepEqual(
    inspect({
      'src/modules/identity/users-admin.service.ts':
        "import '../users/users.service.js';",
      'src/modules/users/users.service.ts': 'export {};',
    }),
    [],
  );
});
test('allows the jobs service as the identity scheduler entry', () => {
  assert.deepEqual(
    inspect({
      'src/modules/identity/jobs-admin.service.ts':
        "import '../jobs/jobs.service.js';",
      'src/modules/jobs/jobs.service.ts': 'export {};',
    }),
    [],
  );
});
for (const statement of [
  "import type { User } from '../users/user.entity.js';",
  "export { User } from '../users/user.entity.js';",
  "void import('../users/user.entity.js');",
  "type User = import('../users/user.entity.js').User;",
  "import '@/modules/users/user.entity.js';",
  "import '../users/../users/user.entity.js';",
])
  test(`rejects private access: ${statement}`, () => {
    assert.match(
      inspect({
        'src/modules/identity/users-admin.service.ts': statement,
        'src/modules/users/user.entity.ts': 'export class User {}',
      }).join('\n'),
      /private module import/,
    );
  });
test('rejects reversed type dependencies and cycles', () => {
  const violations = inspect({
    'src/modules/identity/identity.types.ts':
      "import '../users/users.types.js';",
    'src/modules/users/users.types.ts':
      "import type {} from '../identity/identity.types.js';",
  }).join('\n');
  assert.match(violations, /forbidden module direction/);
  assert.match(violations, /dependency cycle/);
});
test('registration exception is exact and does not authorize another database file', () => {
  const files = {
    'src/database/database.config.ts':
      "import '../modules/users/user.entity.js';",
    'src/modules/users/user.entity.ts': 'export class User {}',
  };
  assert.deepEqual(
    inspect(files, new Set(['src/modules/users/user.entity.ts'])),
    [],
  );
  assert.match(
    inspect(
      {
        ...files,
        'src/database/other.ts': files['src/database/database.config.ts'],
      },
      new Set(['src/modules/users/user.entity.ts']),
    ).join('\n'),
    /private module import/,
  );
});
test('rejects public reexports, common business dependencies and computed imports', () => {
  const violations = inspect({
    'src/modules/users/users.service.ts': "export * from './user.entity.js';",
    'src/modules/users/user.entity.ts': 'export class User {}',
    'src/common/example.ts':
      "import '../modules/users/users.service.js'; void import(target);",
  }).join('\n');
  assert.match(violations, /public file reexports private/);
  assert.match(violations, /technical capability imports business/);
  assert.match(violations, /computed imports/);
});
test('rejects importing the CLI and options from business code', () => {
  const violations = inspect({
    'src/modules/users/users.service.ts':
      "import '../../database/data-source.js'; import '../../database/database.config.js';",
    'src/database/data-source.ts': 'export {};',
    'src/database/database.config.ts': 'export {};',
  }).join('\n');
  assert.match(violations, /CLI data source/);
  assert.match(violations, /business imports database assembly/);
});

test('rejects capability imports of the root and business env access', () => {
  const violations = inspect({
    'src/config/example.ts': "import '../app.module.js';",
    'src/app.module.ts': 'export {};',
    'src/modules/users/users.service.ts': 'void process.env.DATABASE_PASSWORD;',
  }).join('\n');
  assert.match(violations, /capability imports root assembly/);
  assert.match(violations, /business must consume validated configuration/);
});

for (const source of [
  "import { User } from './user.entity.js'; export { User };",
  "import { User as Account } from './user.entity.js'; export { Account as User };",
  "import type { User } from './user.entity.js'; export type { User };",
  "import * as Entities from './user.entity.js'; export { Entities };",
  "import User from './user.entity.js'; export default User;",
  "export { User }; import { User } from './user.entity.js';",
])
  test(`rejects indirect private reexports: ${source}`, () => {
    assert.match(
      inspect({
        'src/modules/users/users.service.ts': source,
        'src/modules/users/user.entity.ts': 'export class User {}',
        'src/modules/identity/users-admin.service.ts':
          "import '../users/users.service.js';",
      }).join('\n'),
      /public file reexports private/,
    );
  });
test('allows private implementation imports and exports of owned service declarations', () => {
  assert.deepEqual(
    inspect({
      'src/modules/users/users.service.ts':
        "import { User } from './user.entity.js'; class UsersService { find() { return new User(); } } export { UsersService };",
      'src/modules/users/user.entity.ts': 'export class User {}',
    }),
    [],
  );
});

test('allows feature wiring and scoped requests while keeping data modules independent', () => {
  assert.deepEqual(
    inspect({
      'src/modules/users/users.module.ts':
        "import './users-data.module.js'; import '../identity/identity.module.js'; import '../identity/users-admin.service.js';",
      'src/modules/users/users.controller.ts':
        "import '../identity/users-admin.service.js'; import '../identity/data-scope.service.js'; import type {} from '../identity/identity.types.js';",
      'src/modules/identity/identity.module.ts':
        "import '../users/users-data.module.js';",
      'src/modules/identity/users-admin.service.ts':
        "import '../users/users.service.js';",
      'src/modules/users/users-data.module.ts': "import './users.service.js';",
      'src/modules/users/users.service.ts': 'export {};',
      'src/modules/identity/identity.types.ts': 'export {};',
      'src/modules/identity/data-scope.service.ts': 'export {};',
    }),
    [],
  );
});

for (const [source, target] of [
  ['users/users.service', 'identity/users-admin.service'],
  ['users/users-data.module', 'identity/identity.module'],
  ['users/users.service', 'identity/data-scope.service'],
  ['users/users.controller', 'identity/files-admin.service'],
  ['users/users.controller', 'files/files.service'],
  ['identity/super-admin.module', 'users/users.module'],
  ['users/users-data.module', 'files/files-data.module'],
  ['users/users.service', 'users/users.controller'],
  ['users/users.service', 'users/users.dto'],
  ['users/users.types', 'users/users.schemas'],
  ['users/users.controller', 'audit/audit.dto'],
  ['users/users-data.module', 'users/users.module'],
]) {
  test(`rejects ${source} depending on ${target}`, () => {
    const violations = inspect({
      [`src/modules/${source}.ts`]: `import '../${target}.js';`,
      [`src/modules/${target}.ts`]: 'export {};',
    });
    assert.match(
      violations.join('\n'),
      /forbidden module direction|persistence imports HTTP assembly/,
    );
  });
}

test('shares the audit wire model only with the declared HTTP consumers', () => {
  assert.deepEqual(
    inspect({
      'src/modules/auth/auth.controller.ts': "import '../audit/audit.dto.js';",
      'src/modules/security/security.controller.ts':
        "import '../audit/audit.dto.js';",
      'src/modules/audit/audit.dto.ts':
        "import type {} from './audit.types.js';",
      'src/modules/audit/audit.types.ts': 'export {};',
    }),
    [],
  );
});
