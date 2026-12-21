import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve, relative, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const moduleNames = [
  'ai',
  'auth',
  'roles',
  'tasks',
  'dashboard',
  'security',
  'system-monitor',
  'jobs',
  'identity',
  'settings',
  'users',
  'sessions',
  'access',
  'audit',
  'dicts',
  'notifications',
  'files',
  'departments',
];
const publicFiles = new Set(
  moduleNames.flatMap((name) => [
    `src/modules/${name}/${name}.module.ts`,
    `src/modules/${name}/${name}.service.ts`,
    `src/modules/${name}/${name}.types.ts`,
  ]),
);
// AI modified: reuse persistence without pulling controllers, guards or workers into the CLI.
const dataModules = new Set([
  'src/modules/access/access.module.ts',
  ...['users', 'sessions', 'settings', 'files', 'audit', 'departments'].map(
    (name) => `src/modules/${name}/${name}-data.module.ts`,
  ),
]);
for (const path of dataModules) publicFiles.add(path);
publicFiles.add('src/modules/tasks/background-tasks.service.ts');
// AI modified: expose only the standalone administrator module and its service to the CLI.
publicFiles.add('src/modules/identity/super-admin.module.ts');
publicFiles.add('src/modules/identity/super-admin.service.ts');
// AI modified: entity registration exceptions must name reviewed files, not entire directories.
const registeredEntities = new Set([
  'src/modules/ai/ai.entity.ts',
  'src/modules/identity/account-factor.entity.ts',
  'src/modules/tasks/background-task.entity.ts',
  'src/modules/jobs/scheduled-job.entity.ts',
  'src/modules/jobs/scheduled-job-run.entity.ts',
  'src/modules/settings/system-setting.entity.ts',
  'src/modules/access/role.entity.ts',
  'src/modules/users/user.entity.ts',
  'src/modules/sessions/session.entity.ts',
  'src/modules/audit/audit-log.entity.ts',
  'src/modules/dicts/dict-type.entity.ts',
  'src/modules/dicts/dict-item.entity.ts',
  'src/modules/notifications/announcement.entity.ts',
  'src/modules/notifications/user-notification.entity.ts',
  'src/modules/files/stored-file.entity.ts',
  'src/modules/departments/department.entity.ts',
]);
// AI modified: only feature entry points can consume their reviewed identity providers.
const identityProviders = {
  auth: ['account-security.service', 'auth-session.service'],
  audit: ['audit-admin.service'],
  dashboard: ['dashboard.service'],
  departments: ['departments-admin.service', 'users-admin.service'],
  dicts: ['dicts-admin.service', 'dicts-import.service'],
  files: ['files-admin.service'],
  jobs: ['jobs-admin.service'],
  notifications: [
    'notification-delivery.service',
    'notification-stream.service',
    'notifications-admin.service',
  ],
  roles: ['roles-admin.service'],
  security: ['login-security.service', 'audit-admin.service'],
  sessions: ['sessions-admin.service'],
  settings: ['settings-admin.service'],
  'system-monitor': ['system-monitor.service'],
  tasks: ['resource-export.worker'],
  users: ['users-admin.service', 'users-import.service'],
};

// AI modified: allow only the HTTP consumers that share a specific feature contract.
const sharedImports = [
  ['auth/auth.controller.ts', 'sessions/sessions.dto.ts'],
  ['auth/auth.controller.ts', 'audit/audit.dto.ts'],
  ['security/security.controller.ts', 'audit/audit.dto.ts'],
  ['departments/departments.controller.ts', 'users/users.dto.ts'],
  ['auth/auth.dto.ts', 'access/access.dto.ts'],
  ['auth/auth.dto.ts', 'access/access.types.ts'],
  ['roles/roles.dto.ts', 'access/access.dto.ts'],
  ['roles/roles.dto.ts', 'access/access.types.ts'],
  ['departments/departments.module.ts', 'users/users.module.ts'],
  ['security/security.module.ts', 'audit/audit.module.ts'],
  ['settings/settings.module.ts', 'files/files.module.ts'],
  ['system-monitor/system-monitor.module.ts', 'files/files.module.ts'],
  ['departments/departments.controller.ts', 'access/access.types.ts'],
  ['roles/roles.schemas.ts', 'access/access.types.ts'],
];

function canUseIdentity(source, feature, target) {
  if (source === 'test/integration/identity.integration-spec.ts')
    return ['users-admin.service', 'roles-admin.service'].some(
      (name) => target === `src/modules/identity/${name}.ts`,
    );
  if (!moduleNames.includes(feature)) return false;
  const isModule = source === `src/modules/${feature}/${feature}.module.ts`;
  if (!isModule && !source.endsWith('.controller.ts')) return false;
  const shared = isModule
    ? ['identity.module']
    : ['identity.types', 'identity-param.decorators', 'data-scope.service'];
  return [...shared, ...(identityProviders[feature] ?? [])].some(
    (name) => target === `src/modules/identity/${name}.ts`,
  );
}

function canImportModule(source, feature, target) {
  if (dataModules.has(target))
    return source.endsWith('.module.ts') && !dataModules.has(source);
  if (feature === 'identity')
    return target.endsWith('.service.ts') || target.endsWith('.types.ts');
  return false;
}

function sourceFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory()
      ? sourceFiles(path)
      : /\.ts$/.test(path)
        ? [path]
        : [];
  });
}
export function checkBoundaries(root, entityFiles = registeredEntities) {
  const configPath = resolve(root, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) throw new Error('Cannot read tsconfig.json');
  const options = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    root,
  ).options;
  const files = [
    ...sourceFiles(resolve(root, 'src')),
    ...sourceFiles(resolve(root, 'test')),
  ];
  const graph = new Map();
  const violations = [];
  const localPath = (path) => relative(root, path).split(sep).join('/');
  for (const file of files) {
    const source = localPath(file);
    const sourceModule = source.match(/^src\/modules\/([^/]+)\//)?.[1];
    const ast = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const targets = new Set();
    graph.set(source, targets);
    const report = (reason) => violations.push(`${source}: ${reason}`);
    // AI modified: local export clauses must retain the origin of their imported bindings.
    const importedFiles = new Map();
    for (const statement of ast.statements) {
      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteralLike(statement.moduleSpecifier) ||
        !statement.importClause
      )
        continue;
      const resolved = ts.resolveModuleName(
        statement.moduleSpecifier.text,
        file,
        options,
        ts.sys,
      ).resolvedModule;
      if (!resolved || resolved.isExternalLibraryImport) continue;
      const target = localPath(resolved.resolvedFileName);
      const clause = statement.importClause;
      if (clause.name) importedFiles.set(clause.name.text, target);
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings))
          importedFiles.set(clause.namedBindings.name.text, target);
        else
          for (const binding of clause.namedBindings.elements)
            importedFiles.set(binding.name.text, target);
      }
    }
    function checkPrivateExport(target) {
      if (
        target?.startsWith('src/modules/') &&
        publicFiles.has(source) &&
        !publicFiles.has(target)
      )
        report(`public file reexports private file: ${target}`);
    }

    function inspect(node) {
      if (
        ts.isExportDeclaration(node) &&
        !node.moduleSpecifier &&
        node.exportClause &&
        ts.isNamedExports(node.exportClause)
      ) {
        for (const binding of node.exportClause.elements)
          checkPrivateExport(
            importedFiles.get((binding.propertyName ?? binding.name).text),
          );
      }
      if (ts.isExportAssignment(node) && ts.isIdentifier(node.expression))
        checkPrivateExport(importedFiles.get(node.expression.text));

      if (
        sourceModule &&
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'process' &&
        node.name.text === 'env'
      )
        report(
          'business must consume validated configuration, not process.env',
        );
      if (
        sourceModule &&
        ts.isElementAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'process' &&
        node.argumentExpression &&
        ts.isStringLiteralLike(node.argumentExpression) &&
        node.argumentExpression.text === 'env'
      )
        report(
          'business must consume validated configuration, not process.env',
        );
      let specifier;
      let isReexport = false;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        specifier = node.moduleSpecifier;
        isReexport = ts.isExportDeclaration(node);
      } else if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument)
      ) {
        specifier = node.argument.literal;
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === 'require'))
      ) {
        specifier = node.arguments[0];
        if (
          source.startsWith('src/') &&
          (!specifier || !ts.isStringLiteralLike(specifier))
        )
          report('computed imports are not allowed');
      } else if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference)
      ) {
        specifier = node.moduleReference.expression;
      }
      if (specifier && ts.isStringLiteralLike(specifier)) {
        const name = specifier.text;
        const resolved = ts.resolveModuleName(
          name,
          file,
          options,
          ts.sys,
        ).resolvedModule;
        if (
          !resolved &&
          (name.startsWith('.') ||
            name.startsWith('#') ||
            name.startsWith('@/'))
        )
          report(`unresolved internal import ${name}`);
        if (
          resolved &&
          !resolved.isExternalLibraryImport &&
          !resolved.resolvedFileName.includes('/node_modules/')
        ) {
          const target = localPath(resolved.resolvedFileName);
          targets.add(target);
          const targetModule = target.match(/^src\/modules\/([^/]+)\//)?.[1];
          const registration =
            source === 'src/database/database.config.ts' &&
            entityFiles.has(target) &&
            !isReexport;
          if (!target.startsWith('src/') && source.startsWith('src/'))
            report(`runtime imports outside src: ${target}`);
          if (
            sourceModule &&
            sourceModule === targetModule &&
            sourceModule !== 'identity' &&
            (dataModules.has(source) ||
              /\.(service|entity|types)\.ts$/.test(source)) &&
            (/\.(controller|dto|schemas)\.ts$/.test(target) ||
              target ===
                `src/modules/${sourceModule}/${sourceModule}.module.ts`)
          )
            report(`persistence imports HTTP assembly: ${target}`);
          if (targetModule && targetModule !== sourceModule && !registration) {
            const usesIdentity =
              targetModule === 'identity' &&
              !isReexport &&
              canUseIdentity(source, sourceModule, target);
            const isSharedImport =
              !isReexport &&
              sharedImports.some(
                ([consumer, dependency]) =>
                  source === 'src/modules/' + consumer &&
                  target === 'src/modules/' + dependency,
              );
            if (!publicFiles.has(target) && !usesIdentity && !isSharedImport)
              report(`private module import: ${target}`);
            if (
              sourceModule &&
              !usesIdentity &&
              !isSharedImport &&
              !canImportModule(source, sourceModule, target)
            )
              report(`forbidden module direction: ${target}`);
            if (/^src\/(config|common|database|health|logging)\//.test(source))
              report(`technical capability imports business: ${target}`);
          }
          if (isReexport) checkPrivateExport(target);
          if (sourceModule && /^src\/database\//.test(target))
            report(`business imports database assembly: ${target}`);
          if (
            /^src\/(config|common)\//.test(source) &&
            /^src\/(database|health|logging)\//.test(target)
          )
            report(`neutral capability imports assembly: ${target}`);
          if (
            source.startsWith('src/') &&
            source.includes('/', 4) &&
            !source.startsWith('src/commands/') &&
            ['src/main.ts', 'src/app.module.ts'].includes(target)
          )
            report(`capability imports root assembly: ${target}`);
          if (target === 'src/database/data-source.ts')
            report('CLI data source must not be imported');
          if (
            target === 'src/database/database.config.ts' &&
            ![
              'src/database/database.module.ts',
              'src/database/data-source.ts',
              'src/database/database.config.spec.ts',
              'src/commands/maintenance-cleanup.ts',
              'test/integration/database.integration-spec.ts',
              'test/integration/identity.integration-spec.ts',
              'test/fixtures/migration-data-source.ts',
            ].includes(source)
          )
            report(
              'database options may only be used by reviewed assembly/test files',
            );
          if (
            source.startsWith('src/') &&
            /\.(spec|e2e-spec|integration-spec)\.ts$/.test(target)
          )
            report('runtime imports a test');
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(ast);
  }
  const visited = new Set();
  const visiting = new Set();
  function detectCycles(source, chain) {
    if (visiting.has(source)) {
      violations.push(`dependency cycle: ${[...chain, source].join(' -> ')}`);
      return;
    }
    if (visited.has(source)) return;
    visiting.add(source);
    for (const target of graph.get(source) ?? [])
      detectCycles(target, [...chain, source]);
    visiting.delete(source);
    visited.add(source);
  }
  for (const source of graph.keys()) detectCycles(source, []);
  return violations;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const violations = checkBoundaries(root);
  if (violations.length) {
    console.error(violations.join('\n'));
    process.exitCode = 1;
  } else console.log('Dependency boundaries passed');
}
