import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { planModule } from './module-registration.mjs';

const json = JSON.stringify;
// AI modified: entity metadata and CREATE TABLE must use the same PostgreSQL type and length.
const textColumn = { type: 'varchar', length: 255 };
const columnTypes = {
  number: { type: 'double precision' },
  boolean: { type: 'boolean' },
  string: textColumn,
  enum: textColumn,
};
const fieldType = (field) =>
  field.choices
    ? field.choices.map((choice) => json(choice)).join(' | ')
    : field.type;

function fieldRule(field, validation) {
  const error = "{error:'值无效'}";
  if (field.choices) return `z.enum(${json(field.choices)},${error})`;
  if (field.type !== 'string') return `z.${field.type}(${error})`;
  const check = validation(field, 'text');
  return (
    `z.string(${error}).trim().max(255,'值无效')` +
    (field.required ? ".min(1,'值无效')" : '') +
    (check ? `.refine(text=>${check},'值无效')` : '')
  );
}

function dtoFields(fields, mode) {
  return fields
    .map((field) => {
      const optional =
        mode === 'update' || (mode === 'create' && !field.required);
      const type = field.choices
        ? 'enum:' + json(field.choices)
        : 'type:' +
          { string: 'String', boolean: 'Boolean', number: 'Number' }[
            field.type
          ];
      return `@ApiProperty${optional ? 'Optional' : ''}({${type}})
      ${field.key}${optional ? '?' : '!'}: ${fieldType(field)};`;
    })
    .join('\n');
}

// AI modified: both frontends stage the same backend files and commit the two projects together.
export async function stagePairedModule(backend, options) {
  const {
    name,
    subject,
    fields,
    crud,
    withDataScope,
    force,
    wiring,
    validation,
  } = options;
  const { changes, folder, table, model, timestamp, previous } = planModule(
    backend.root,
    { ...options, paired: true },
  );
  const filters = fields.filter((field) => field.filter);
  const optional = fields.filter((field) => !field.required);
  const style = await resolveConfig(resolve(backend.root, 'package.json'));
  const render = (file, replacements) =>
    readFileSync(
      new URL('./templates/' + file, import.meta.url),
      'utf8',
    ).replace(/__([A-Z_]+?)__/g, (_, key) => {
      const token = {
        NAME: name,
        MODEL: model,
        SUBJECT: subject,
        ...replacements,
      }[key];
      if (token === undefined) throw Error('Unknown template key: ' + key);
      return token;
    });
  const create = (path, source) =>
    backend.write(path, source, { create: true, force });
  const scopeColumns = withDataScope
    ? `
  @Index('IDX_${table}_created_by')
  @Column({ name: 'created_by_user_id', type: 'uuid' })
  createdByUserId!: string;

  @Index('IDX_${table}_department')
  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId!: string | null;`
    : '';
  const columns = fields
    .map(
      (field) =>
        `  @Column(${json({ name: field.key, ...columnTypes[field.type] })})\n  ${field.key}!: ${fieldType(field)};`,
    )
    .join('\n');
  create(
    folder + '/' + name + '.entity.ts',
    `import {Column,Entity,${withDataScope ? 'Index,' : ''}PrimaryGeneratedColumn} from 'typeorm';
@Entity({name:'${table}'})
export class ${model}Entity {
  @PrimaryGeneratedColumn('uuid') id!: string;
${columns}${scopeColumns}
}`,
  );
  create(
    folder + '/' + name + '.schemas.ts',
    render('module-schemas.ts.tpl', {
      FILTER_IMPORT: filters.length ? ', optionalFilter' : '',
      QUERY_SCHEMA: filters.length
        ? '.and(z.object({' +
          filters.map((f) => f.key + ':optionalFilter').join(',') +
          '}))'
        : '',
      FIELDS: fields
        .map((f) => f.key + ':' + fieldRule(f, validation))
        .join(',\n'),
      DEFAULTS: optional.length
        ? '.extend({' +
          optional
            .map((field) => {
              const initial =
                field.choices?.[0] ??
                { boolean: false, number: 0, string: '' }[field.type];
              return (
                field.key +
                ':fields.shape.' +
                field.key +
                '.default(' +
                json(initial) +
                ')'
              );
            })
            .join(',') +
          '})'
        : '',
    }),
  );
  create(
    folder + '/' + name + '.dto.ts',
    `import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
    import type { ${model}Entity } from './${name}.entity.js';
    export class Create${subject}Dto { ${dtoFields(fields, 'create')} }
    export class Update${subject}Dto { ${dtoFields(fields, 'update')} }
    export class ${subject}Dto implements ${model}Entity {
      @ApiProperty({type:String, format:'uuid'}) id!:string;
      ${dtoFields(fields, 'record')}
      ${
        withDataScope
          ? `
        @ApiProperty({type:String,format:'uuid'}) createdByUserId!:string;
        @ApiProperty({type:String,format:'uuid',nullable:true}) departmentId!:string|null;
      `
          : ''
      }
    }`,
  );
  create(
    folder + '/' + name + '.service.ts',
    render('module-service.ts.tpl', {
      IN_IMPORT:
        (withDataScope || filters.some((f) => f.choices) ? ', In' : '') +
        (filters.some((f) => f.kind === 'string') ? ', ILike' : ''),
      ESCAPE_IMPORT: filters.some((f) => f.kind === 'string')
        ? "import { escapeLikePattern } from '../../common/request-parsers.js';"
        : '',
      SCOPE_PARAM: withDataScope
        ? ', allowedUserIds: readonly string[] | undefined'
        : '',
      SCOPE_ARG: withDataScope ? ', allowedUserIds' : '',
      EDITABLE_KEYS: fields.map((f) => json(f.key)).join(' | '),
      FILTER_FIELDS: filters.length
        ? ' & {' + filters.map((f) => f.key + '?: string').join(';') + '}'
        : '',
      SCOPE_WHERE: withDataScope
        ? `
  // Apply ownership in the SQL predicate for both reads and writes.
  private ownership(allowedUserIds: readonly string[] | undefined) {
    return allowedUserIds === undefined ? {} : { createdByUserId: In([...allowedUserIds]) };
  }`
        : '',
      LIST_WHERE: filters.length
        ? `
      where:{${withDataScope ? '...this.ownership(allowedUserIds),' : ''}
      ${filters
        .map((f) => {
          const param = 'query.' + f.key;
          const term =
            f.kind === 'string'
              ? `ILike('%'+escapeLikePattern(${param})+'%')`
              : f.choices
                ? `In((${json(f.choices)} as const).filter(choice=>choice===${param}))`
                : param;
          return `...(${param}?{${f.key}:${term}}:{}),`;
        })
        .join('\n')}},`
        : withDataScope
          ? '\n      where: this.ownership(allowedUserIds),'
          : '',
      RECORD_WHERE: withDataScope
        ? '{ id, ...this.ownership(allowedUserIds) }'
        : '{ id }',
    }),
  );
  create(
    folder + '/' + name + '.module.ts',
    `import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
${withDataScope ? "import { IdentityModule } from '../identity/identity.module.js';" : ''}
import { ${model}Controller } from './${name}.controller.js';
import { ${model}Entity } from './${name}.entity.js';
import { ${model}Service } from './${name}.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([${model}Entity])${withDataScope ? ', IdentityModule' : ''}],
  controllers: [${model}Controller],
  providers: [${model}Service],
  exports: [${model}Service],
})
export class ${model}Module {}`,
  );
  const requestParam = withDataScope
    ? '@Req() req: AuthenticatedRequest, '
    : '';
  const scopeArg = withDataScope ? ', await this.allowedCreators(req)' : '';
  create(
    folder + '/' + name + '.controller.ts',
    render('module-controller.ts.tpl', {
      CLASS_PERMISSION: crud
        ? ''
        : `@RequirePermission('manage', '${subject}')`,
      ...Object.fromEntries(
        ['read', 'create', 'update', 'delete'].map((action) => [
          action.toUpperCase(),
          crud ? `@RequirePermission('${action}', '${subject}')` : '',
        ]),
      ),
      QUERY_IMPORT: filters.length ? 'ApiQuery,' : '',
      FILTER_QUERY: filters
        .map((f) => `@ApiQuery({name:'${f.key}',type:String,required:false})`)
        .join('\n'),
      UPDATE_BODY: withDataScope
        ? '@Body() body:unknown'
        : '@Body(schemaPipe(updateSchema)) changes:UpdateInput',
      REQ_IMPORT: withDataScope ? ', Req' : '',
      SCOPE_IMPORTS: withDataScope
        ? "\nimport { DataScopeService } from '../identity/data-scope.service.js';\nimport type { AuthenticatedRequest } from '../identity/identity.types.js';"
        : '',
      SCOPE_INJECTION: withDataScope
        ? '\n    @Inject(DataScopeService) private readonly dataScope: DataScopeService,'
        : '',
      SCOPE_RESOLUTION: withDataScope
        ? `
  private async allowedCreators(req: AuthenticatedRequest) {
    const scope = await this.dataScope.resolveDataScope(req.principal!);
    return scope.mode === 'all' ? undefined : (scope.userIds ?? []);
  }
`
        : '',
      REQUEST: requestParam,
      SCOPE_ARG: scopeArg,
      UPDATE_SCOPE_CHECK: withDataScope
        ? `
    const allowedCreators = await this.allowedCreators(req);
    // Resolve visibility before reporting field errors for a record.
    await this.records.get(id, allowedCreators);
    const changes: UpdateInput = await schemaPipe(updateSchema).transform(body, {type:'body'});`
        : '',
      UPDATE_SCOPE_ARG: withDataScope ? ', allowedCreators' : '',
      CREATE_INPUT: withDataScope
        ? `{ ...input, createdByUserId: req.principal!.user.id, departmentId: req.principal!.user.departmentId }`
        : 'input',
    }),
  );
  const migrations = 'src/database/migrations';
  const suffix = '-Create' + model + 'Table.ts';
  const tableColumns = fields.map((field) => {
    const { type, length } = columnTypes[field.type];
    const sqlType = length ? `${type}(${length})` : type;
    return '"' + field.key + '" ' + sqlType + ' NOT NULL';
  });
  if (withDataScope)
    tableColumns.push(
      '"created_by_user_id" uuid NOT NULL',
      '"department_id" uuid',
    );
  const indexSql = withDataScope
    ? `
    await queryRunner.query('CREATE INDEX "IDX_${table}_created_by" ON "${table}" ("created_by_user_id")');
    await queryRunner.query('CREATE INDEX "IDX_${table}_department" ON "${table}" ("department_id")');`
    : '';
  const migrationSource = `import type { MigrationInterface, QueryRunner } from 'typeorm';
export class Create${model}Table${timestamp} implements MigrationInterface {
 async up(queryRunner:QueryRunner) {
    await queryRunner.query('CREATE TABLE "${table}" (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ${tableColumns.join(', ')})');${indexSql}
 }
 async down(queryRunner:QueryRunner){await queryRunner.query('DROP TABLE "${table}"');}
}`;
  // AI modified: an applied migration keeps its identity and contents across forced regeneration.
  if (previous) {
    // Compare the template tokens so formatting outside SQL does not prevent regeneration.
    const migrationTokens = (source) => {
      const tokens =
        source.match(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|[\w$]+|[^\s]/g) ?? [];
      return JSON.stringify(
        tokens.filter(
          (token, index) => token !== ',' || tokens[index + 1] !== ')',
        ),
      );
    };
    if (
      migrationTokens(backend.read(previous)) !==
      migrationTokens(migrationSource)
    )
      throw Error('Changing an existing table requires a new migration.');
  } else {
    create(migrations + '/' + timestamp + suffix, migrationSource);
  }
  for (const [file, { before, after }] of changes) {
    if (backend.read(file) !== before)
      throw Error('File changed during planning: ' + file);
    if (wiring) backend.write(file, after);
    else
      console.log(
        'register ' +
          file +
          ': ' +
          after
            .split('\n')
            .filter((line) => !before.includes(line.trim()))
            .join('\n'),
      );
  }
  for (const [file, edit] of backend.files) {
    // AI modified: formatting must never replace the snapshot used to detect concurrent saves.
    edit.after = await format(edit.after, { ...style, filepath: file });
    if (edit.before?.toString('utf8') === edit.after)
      backend.files.delete(file);
  }
}
