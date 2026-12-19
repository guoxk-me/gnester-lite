import { existsSync, globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

const access = 'src/modules/access/access.types.ts';
const app = 'src/app.module.ts';
const registry = 'src/database/database.config.ts';
const boundaries = 'scripts/check-boundaries.mjs';

// AI modified: only literals in the named registry count, even for names such as "process".
function registryEntries(tree, name) {
  for (const statement of tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (declaration.name.getText() !== name) continue;
      let init = declaration.initializer;
      if (init && ts.isAsExpression(init)) init = init.expression;
      if (
        init &&
        ts.isNewExpression(init) &&
        init.expression.getText() === 'Set'
      )
        init = init.arguments?.[0];
      if (init && ts.isArrayLiteralExpression(init)) return init;
    }
  }
  throw Error('Expected one template marker: ' + name);
}

function insertEntry(source, array, entry) {
  const start = array.getStart() + 1;
  return source.slice(0, start) + '\n' + entry + ',' + source.slice(start);
}

// AI modified: imports and runtime registrations may be removed independently.
function registerDependency(file, source, identifier, path, key) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  let imported = false;
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const clause = statement.importClause;
    const binding = clause?.namedBindings?.elements?.find(
      (entry) => entry.name.text === identifier,
    );
    if (!binding) continue;
    if (
      statement.moduleSpecifier.text !== path ||
      clause.isTypeOnly ||
      binding.isTypeOnly ||
      (binding.propertyName && binding.propertyName.text !== identifier)
    )
      throw Error('Import already exists: ' + identifier);
    imported = true;
  }
  const arrays = [];
  function visit(node) {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.text === key &&
      ts.isArrayLiteralExpression(node.initializer) &&
      (key !== 'imports' || node.parent.parent.expression?.text === 'Module')
    )
      arrays.push(node.initializer);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  if (arrays.length !== 1) throw Error('Expected one template marker: ' + key);
  const [array] = arrays;
  if (
    !array.elements.some(
      (entry) => ts.isIdentifier(entry) && entry.text === identifier,
    )
  )
    source = insertEntry(source, array, identifier);
  return imported
    ? source
    : `import { ${identifier} } from '${path}';\n` + source;
}

// AI modified: read literal keys instead of matching formatted permission objects.
function registerPermissions(source, { subject, label, crud }, ownsSubject) {
  const tree = ts.createSourceFile(
    access,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const subjects = registryEntries(tree, 'APP_SUBJECTS');
  const catalog = registryEntries(tree, 'PERMISSION_CATALOG');
  const registered = subjects.elements.filter(
    (entry) => entry.text === subject,
  );
  const previous = catalog.elements.filter((entry) => {
    if (!ts.isObjectLiteralExpression(entry))
      throw Error('Expected literal permission entries');
    const field = (name) =>
      entry.properties.find((property) => property.name?.text === name)
        ?.initializer?.text;
    const key = field('key');
    if (field('subject') !== subject && key?.split(':')[1] !== subject)
      return false;
    if (field('subject') !== subject || key !== field('action') + ':' + subject)
      throw Error('Conflicting permission key: ' + key);
    // AI modified: collapsing individual grants into manage could promote read-only roles.
    if (ownsSubject && !crud && field('action') !== 'manage')
      throw Error(
        'Migrate existing role grants before switching CRUD to manage: ' +
          subject,
      );
    return true;
  });
  if (!ownsSubject && (registered.length || previous.length))
    throw Error('Subject or entity already exists: ' + subject);

  const actions = crud ? ['read', 'create', 'update', 'delete'] : ['manage'];
  const grants = actions.map((action) =>
    JSON.stringify({
      key: action + ':' + subject,
      action,
      subject,
      label:
        ({ read: '查看', create: '新增', update: '编辑', delete: '删除' }[
          action
        ] ?? '') + label.trim(),
      group: '业务管理',
    }),
  );
  // Preserve unrelated entries, comments and order. Replace only this module's grants.
  const edits = [];
  for (const [array, matches, content] of [
    [subjects, registered, JSON.stringify(subject)],
    [catalog, previous, grants.join(',\n')],
  ]) {
    if (!matches.length) {
      const start = array.getStart() + 1;
      edits.push([start, start, '\n' + content + ',']);
    } else {
      edits.push([matches[0].getStart(), matches[0].end, content]);
      for (const extra of matches.slice(1)) {
        const comma = source.slice(extra.end).match(/^\s*,/);
        edits.push([
          // Keep comments, but remove indentation belonging to discarded duplicates.
          source.slice(extra.pos, extra.getStart()).trim()
            ? extra.getStart()
            : extra.pos,
          extra.end + (comma?.[0].length ?? 0),
          '',
        ]);
      }
    }
  }
  for (const [start, end, content] of edits.sort((a, b) => b[0] - a[0]))
    source = source.slice(0, start) + content + source.slice(end);
  return source;
}

// AI modified: standalone and paired generators preflight the same sources before either project writes.
export function planModule(root, options) {
  const { name, subject, force = false, paired = false } = options;
  const model = name
    .split('-')
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join('');
  const entity = (paired ? model : subject) + 'Entity';
  const folder = 'src/modules/' + name;
  const table = name.replaceAll('-', '_');
  const read = (file) => readFileSync(resolve(root, file), 'utf8');
  const hasFile = (file) => existsSync(resolve(root, file));
  const files = (pattern) => globSync(pattern, { cwd: root });
  const ownController = folder + '/' + name + '.controller.ts';
  const permission = new RegExp(
    `@RequirePermission\\(\\s*['"]\\w+['"]\\s*,\\s*['"]${subject}['"]`,
  );
  const migrations = files('src/database/migrations/*.ts');
  const previous = migrations.find((file) =>
    file.endsWith('-Create' + model + 'Table.ts'),
  );
  const regenerating =
    paired &&
    force &&
    !!previous &&
    hasFile(ownController) &&
    permission.test(read(ownController)) &&
    hasFile(folder + '/' + name + '.entity.ts') &&
    read(folder + '/' + name + '.entity.ts').includes('class ' + entity + ' ');
  if (model === 'TypeOrm')
    throw Error('Module name conflicts with TypeOrmModule');
  if (
    !regenerating &&
    (hasFile(folder) || new RegExp(`\\b${model}Module\\b`).test(read(app)))
  )
    throw Error('Module or route already exists: ' + name);
  const controller = new RegExp(`@Controller\\(\\s*['"]api/${name}(?:/|['"])`);
  const route = new RegExp(
    `@(?:Get|Post|Put|Patch|Delete|All)\\(\\s*['"]${name}(?:/|['"])`,
  );
  for (const file of files('src/modules/**/*.controller.ts')) {
    if (regenerating && file === ownController) continue;
    const source = read(file);
    if (
      controller.test(source) ||
      (/@Controller\(['"]api['"]\)/.test(source) && route.test(source))
    )
      throw Error('Module or route already exists: ' + name);
    if (permission.test(source))
      throw Error('Subject or entity already exists: ' + subject);
  }
  if (!regenerating && new RegExp(`\\b${entity}\\b`).test(read(registry)))
    throw Error('Subject or entity already exists: ' + subject);
  // A core-only snapshot cannot reveal model names belonging to disabled extensions.
  const dto = new RegExp(`\\bclass\\s+((?:Create|Update)?${subject}Dto)\\b`);
  for (const file of files('src/**/*.ts')) {
    if (regenerating && file === folder + '/' + name + '.dto.ts') continue;
    const collision = read(file).match(dto);
    if (collision)
      throw Error('DTO already exists: ' + collision[1] + ' in ' + file);
  }
  const creation = new RegExp(
    `CREATE\\s+(?:TABLE|VIEW)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?"?${table}"?(?=\\s|\\()`,
    'i',
  );
  if (
    (previous && !regenerating) ||
    ['migrations', 'typeorm_metadata'].includes(table) ||
    migrations.some(
      (file) =>
        !(regenerating && file === previous) && creation.test(read(file)),
    )
  )
    throw Error('Table already exists: ' + table);
  const timestamp = regenerating
    ? Number(previous.match(/(\d{13})-/)[1])
    : Math.max(
        Date.now(),
        ...migrations.map(
          (file) => Number(file.match(/(\d{13})-/)?.[1] ?? 0) + 1,
        ),
      );
  const changes = new Map();
  function revise(file, edit) {
    const before = read(file);
    const after = edit(before);
    if (after !== before) changes.set(file, { before, after });
  }
  revise(access, (source) =>
    registerPermissions(source, options, regenerating),
  );
  for (const [file, identifier, path, key] of [
    [
      app,
      model + 'Module',
      './modules/' + name + '/' + name + '.module.js',
      'imports',
    ],
    [
      registry,
      entity,
      '../modules/' + name + '/' + name + '.entity.js',
      'entities',
    ],
  ]) {
    revise(file, (source) =>
      registerDependency(file, source, identifier, path, key),
    );
  }
  revise(boundaries, (source) => {
    for (const [key, entry] of [
      ['moduleNames', name],
      ['registeredEntities', folder + '/' + name + '.entity.ts'],
    ]) {
      const tree = ts.createSourceFile(
        boundaries,
        source,
        ts.ScriptTarget.Latest,
        true,
      );
      const array = registryEntries(tree, key);
      if (
        !array.elements.some(
          (element) =>
            ts.isStringLiteralLike(element) && element.text === entry,
        )
      )
        source = insertEntry(source, array, JSON.stringify(entry));
    }
    return source;
  });
  return { changes, folder, table, model, timestamp, previous };
}
