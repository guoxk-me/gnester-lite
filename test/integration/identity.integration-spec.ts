import 'reflect-metadata';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { CreateAiTables1765100000000 } from '../../src/database/migrations/1765100000000-CreateAiTables.js';
import type { HttpConfiguration } from '../../src/config/configuration.js';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module.js';
import { configureDatabase } from '../../src/database/database.config.js';
import { AccessService } from '../../src/modules/access/access.service.js';
import { DictsService } from '../../src/modules/dicts/dicts.service.js';
import { UsersService } from '../../src/modules/users/users.service.js';
import { BackgroundTasksService } from '../../src/modules/tasks/background-tasks.service.js';
import { JobsService } from '../../src/modules/jobs/jobs.service.js';
import { GuardSiteLogoReferences1765050000000 } from '../../src/database/migrations/1765050000000-GuardSiteLogoReferences.js';
import { ResourceTasks1765000000000 } from '../../src/database/migrations/1765000000000-ResourceTasks.js';
import { CreateAccountFactors1764950000000 } from '../../src/database/migrations/1764950000000-CreateAccountFactors.js';
import { CreateScheduledJobsTables1764850000000 } from '../../src/database/migrations/1764850000000-CreateScheduledJobsTables.js';
import { AddReceiptCreationTime1764800000000 } from '../../src/database/migrations/1764800000000-AddReceiptCreationTime.js';
import { cleanExpiredRecords } from '../../src/database/maintenance.js';
import { InitIdentitySchema1764250000000 } from '../../src/database/migrations/1764250000000-InitIdentitySchema.js';
import { CreateAuditLogsTable1764300000000 } from '../../src/database/migrations/1764300000000-CreateAuditLogsTable.js';
import { CreateDictsTables1764350000000 } from '../../src/database/migrations/1764350000000-CreateDictsTables.js';
import { CreateNotificationsTables1764400000000 } from '../../src/database/migrations/1764400000000-CreateNotificationsTables.js';
import { CreateStoredFilesTable1764450000000 } from '../../src/database/migrations/1764450000000-CreateStoredFilesTable.js';
import { CreateDepartmentsAndUserDept1764500000000 } from '../../src/database/migrations/1764500000000-CreateDepartmentsAndUserDept.js';
import { AddUserAvatarUrl1764550000000 } from '../../src/database/migrations/1764550000000-AddUserAvatarUrl.js';
import { AddDepartmentLeaderUserId1764600000000 } from '../../src/database/migrations/1764600000000-AddDepartmentLeaderUserId.js';
import { CreateCompletedWrites1764650000000 } from '../../src/database/migrations/1764650000000-CreateCompletedWrites.js';
import { AddRoleDataScope1764750000000 } from '../../src/database/migrations/1764750000000-AddRoleDataScope.js';
import { CreateSystemSettingsTable1764700000000 } from '../../src/database/migrations/1764700000000-CreateSystemSettingsTable.js';
import { LoggingRuntime } from '../../src/logging/logging.js';
import { setupHttp } from '../../src/bootstrap/http.js';
import { SuperAdminModule } from '../../src/modules/identity/super-admin.module.js';
import { SuperAdminService } from '../../src/modules/identity/super-admin.service.js';
import { RolesAdminService } from '../../src/modules/identity/roles-admin.service.js';
import { UsersAdminService } from '../../src/modules/identity/users-admin.service.js';
import { testConfiguration } from '../fixtures/configuration.js';

const testDatabaseName = `gnester_lite_identity_${randomBytes(6).toString('hex')}`;
// AI modified: exercise the real SDK and fragmented tool responses without credentials or outbound calls.
let partialAttempts = 0;
const model = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += String(chunk);
  if (body.includes('response_format')) {
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        choices: [{ message: { content: 'invalid summary' } }],
      }),
    );
    return;
  }
  res.setHeader('content-type', 'text/event-stream');
  const send = (delta: object, finish: string | null = null) =>
    res.write(
      'data: ' +
        JSON.stringify({ choices: [{ delta, finish_reason: finish }] }) +
        '\n\n',
    );
  // AI modified: deliver visible text followed by a premature end, then a successful retry.
  if (body.includes('中断用例')) {
    if (body.includes('未完成的第一段')) send({ content: '意外重放' }, 'stop');
    else if (body.includes('稍后重试') && partialAttempts >= 2)
      send({ content: '重试成功' }, 'stop');
    else {
      if (!body.includes('稍后重试') || ++partialAttempts === 1)
        send({ content: '未完成的第一段' });
      res.end('data: [DONE]\n\n');
      return;
    }
  } else if (body.includes('"role":"tool"') && body.includes('model-private')) {
    send({ content: '操作完成' }, 'stop');
  } else {
    send({
      reasoning_content: 'model-private',
      tool_calls: [
        {
          index: 0,
          id: 'transfer1',
          type: 'function',
          function: { name: 'departments_transfer_members', arguments: '{' },
        },
      ],
    });
    send(
      { tool_calls: [{ index: 0, function: { arguments: '}' } }] },
      'tool_calls',
    );
  }
  res.end(
    'data: {"choices":[],"usage":{"prompt_tokens":20,"completion_tokens":10}}\n\ndata: [DONE]\n\n',
  );
});
const baseConfiguration = testConfiguration(testDatabaseName);
const configuration: HttpConfiguration = {
  ...baseConfiguration,
  extensions: [...baseConfiguration.extensions, 'ai'],
  ai: { ...baseConfiguration.ai, apiKey: '[REDACTED_SECRET]', enabled: true },
};
const logging = new LoggingRuntime(configuration);

let maintenanceConnection: DataSource;
let migrationConnection: DataSource;
let application: NestExpressApplication<Server> | undefined;
let hasCreatedDatabase = false;

function extractCookies(setCookieHeader: unknown): string {
  if (!Array.isArray(setCookieHeader)) return '';
  return setCookieHeader
    .map((entry) => String(entry).split(';')[0])
    .filter(Boolean)
    .join('; ');
}

beforeAll(async () => {
  maintenanceConnection = new DataSource({
    ...configureDatabase(configuration.database),
    database: 'postgres',
  });
  await maintenanceConnection.initialize();
  await maintenanceConnection.query(`CREATE DATABASE "${testDatabaseName}"`);
  hasCreatedDatabase = true;

  migrationConnection = new DataSource({
    ...configureDatabase(configuration.database),
    migrations: [
      InitIdentitySchema1764250000000,
      CreateAuditLogsTable1764300000000,
      CreateDictsTables1764350000000,
      CreateNotificationsTables1764400000000,
      CreateStoredFilesTable1764450000000,
      CreateDepartmentsAndUserDept1764500000000,
      AddUserAvatarUrl1764550000000,
      AddDepartmentLeaderUserId1764600000000,
      CreateCompletedWrites1764650000000,
      CreateSystemSettingsTable1764700000000,
      AddRoleDataScope1764750000000,
      AddReceiptCreationTime1764800000000,
      CreateScheduledJobsTables1764850000000,
      CreateAccountFactors1764950000000,
      ResourceTasks1765000000000,
      GuardSiteLogoReferences1765050000000,
      CreateAiTables1765100000000,
    ],
  });
  await migrationConnection.initialize();
  await migrationConnection.runMigrations();
  await migrationConnection.undoLastMigration();
  expect(
    await migrationConnection.query(
      "SELECT to_regclass('ai_runs')::text AS name",
    ),
  ).toEqual([{ name: null }]);
  await migrationConnection.undoLastMigration();
  expect(
    await migrationConnection.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name='system_settings' AND column_name='is_external_logo'",
    ),
  ).toEqual([]);
  await migrationConnection.undoLastMigration();
  expect(
    (
      await migrationConnection.query<{ name: string | null }[]>(
        "SELECT to_regclass('background_tasks')::text AS name",
      )
    )[0]?.name,
  ).toBeNull();
  await migrationConnection.undoLastMigration();
  expect(
    (
      await migrationConnection.query<{ name: string | null }[]>(
        "SELECT to_regclass('account_factors')::text AS name",
      )
    )[0]?.name,
  ).toBeNull();
  await migrationConnection.undoLastMigration();
  expect(
    (
      await migrationConnection.query<{ name: string | null }[]>(
        "SELECT to_regclass('scheduled_jobs')::text AS name",
      )
    )[0]?.name,
  ).toBeNull();
  // AI modified: a broken, pre-existing logo must not prevent unrelated site edits after upgrade.
  await migrationConnection.query(
    `INSERT INTO system_settings(key, "group", is_public, value_json) VALUES ('site','site',true,$1)`,
    [{ logoUrl: '/api/files/' + randomUUID() + '/content' }],
  );
  await migrationConnection.runMigrations();
  await migrationConnection.destroy();

  await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', resolve));
  const address = model.address();
  if (!address || typeof address === 'string')
    throw new Error('No test server');
  Object.assign(configuration.ai, {
    baseUrl: 'http://127.0.0.1:' + address.port,
  });
  await logging.ready();
  const moduleRef = await Test.createTestingModule({
    // AI modified: the CLI provider is a test fixture, not a dependency of the HTTP application.
    imports: [AppModule.register(configuration, logging), SuperAdminModule],
  }).compile();
  application = moduleRef.createNestApplication();
  // AI modified: exercise the injected task repository before Nest starts the export poller.
  await checkExportRetry(
    moduleRef.get(DataSource),
    moduleRef.get(BackgroundTasksService),
  );
  setupHttp(application, configuration);
  await application.init();
}, 60_000);

async function checkExportRetry(
  database: DataSource,
  tasks: BackgroundTasksService,
) {
  const roleId = randomUUID();
  const ownerId = randomUUID();
  await database.query(
    "INSERT INTO roles(id,code,name) VALUES($1,'export_test','Export test')",
    [roleId],
  );
  await database.query(
    "INSERT INTO users(id,username,display_name,role_id,password_hash) VALUES($1,'export_test','Export test',$2,'unused')",
    [ownerId, roleId],
  );
  const { id } = await tasks.enqueue(ownerId);
  await expect(tasks.enqueue(ownerId)).rejects.toMatchObject({
    status: 409,
    code: 'TASK_CONFLICT',
  });
  let markStarted!: () => void;
  let allowFinish!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const resume = new Promise<void>((resolve) => {
    allowFinish = resolve;
  });
  const expired = tasks.runNext(async () => {
    markStarted();
    await resume;
    return { rows: [] };
  });
  await started;
  await database.query(
    "UPDATE background_tasks SET updated_at=now()-interval '11 minutes' WHERE id=$1",
    [id],
  );
  await tasks.maintain();
  await tasks.enqueue(ownerId, undefined, id);
  const retried = await tasks.runNext(async () => {
    allowFinish();
    await expired;
    return { rows: [] };
  });
  expect(await expired).toBeUndefined();
  expect(retried).toEqual({ ownerId, completed: true });
  await database.query('DELETE FROM users WHERE id=$1', [ownerId]);
  await database.query('DELETE FROM roles WHERE id=$1', [roleId]);
}

afterAll(async () => {
  model.close();
  await application?.close();
  await logging.close();
  if (hasCreatedDatabase && maintenanceConnection?.isInitialized) {
    await maintenanceConnection.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [testDatabaseName],
    );
    await maintenanceConnection.query(
      `DROP DATABASE IF EXISTS "${testDatabaseName}"`,
    );
  }
  if (maintenanceConnection?.isInitialized) {
    await maintenanceConnection.destroy();
  }
}, 30_000);

describe('Repository injection', () => {
  it('keeps reads and writes on the caller transaction and rolls back both dictionary tables', async () => {
    const database = application!.get(DataSource);
    const dictionaries = application!.get(DictsService);
    const code = 'tx_dictionary';
    const rollback = new Error('discard fixture');
    // AI modified: injected repositories outside this transaction must not see uncommitted changes.
    await expect(
      database.transaction(async (manager) => {
        const type = await dictionaries.createType(
          { code, name: 'Transaction', description: '', enabled: true },
          manager,
        );
        const entry = {
          dictTypeId: type.id,
          label: 'Pending',
          value: 'pending',
          sortOrder: 1,
          enabled: true,
          color: 'default' as const,
          description: '',
        };
        await dictionaries.createItem(entry, manager);
        expect(await dictionaries.findTypeById(type.id, manager)).toMatchObject(
          { itemCount: 1 },
        );
        expect(await dictionaries.findTypeById(type.id)).toBeNull();
        await expect(
          manager.transaction((row) => dictionaries.createItem(entry, row)),
        ).rejects.toMatchObject({
          status: 409,
          code: 'DICT_ITEM_VALUE_EXISTS',
          fieldErrors: { value: '该键值已存在' },
        });
        expect(
          await dictionaries.listEnabledOptionsByCode(code, manager),
        ).toHaveLength(1);
        throw rollback;
      }),
    ).rejects.toBe(rollback);
    expect(await dictionaries.listTypes({ keyword: code })).toEqual({
      records: [],
      total: 0,
    });
  });

  it('reports field conflicts on concurrent writes and propagates unrelated database errors', async () => {
    const database = application!.get(DataSource);
    const access = application!.get(AccessService);
    const users = application!.get(UsersService);
    const role = {
      code: 'repo_role',
      name: 'Repo role',
      description: '',
      permissions: [],
    };
    const account = {
      username: 'repo_user',
      displayName: 'Test',
      email: null,
      enabled: true,
      passwordHash: 'unused',
      mustChangePassword: false,
      tempPasswordExpiresAt: null,
    };
    try {
      const created = await access.createRole(role);
      await expect(
        access.createRole({ ...role, name: 'Other name' }),
      ).rejects.toMatchObject({
        status: 409,
        code: 'ROLE_CONFLICT',
        fieldErrors: { code: '角色编码已存在' },
      });
      await expect(
        access.createRole({ ...role, code: 'other_role' }),
      ).rejects.toMatchObject({
        status: 409,
        code: 'ROLE_CONFLICT',
        fieldErrors: { name: '角色名称已存在' },
      });
      const attempts = await Promise.allSettled(
        [account.username, account.username.toUpperCase()].map((username) =>
          users.createUser({ ...account, username, roleId: created.id }),
        ),
      );
      expect(
        attempts.filter((attempt) => attempt.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        attempts.find((attempt) => attempt.status === 'rejected')?.reason,
      ).toMatchObject({
        status: 409,
        code: 'USERNAME_CONFLICT',
        fieldErrors: { username: '用户名已存在' },
      });
      await expect(
        users.createUser({
          ...account,
          username: 'missing_role',
          roleId: randomUUID(),
        }),
      ).rejects.toMatchObject({ driverError: { code: '23503' } });
    } finally {
      await database.query('DELETE FROM users WHERE LOWER(username)=$1', [
        account.username,
      ]);
      await database.query('DELETE FROM roles WHERE code=$1', [role.code]);
    }
  });
});

describe('Identity real-PostgreSQL integration', () => {
  it('enforces admin bootstrap, forced password change, CSRF/auth-context guards, and RBAC invariants', async () => {
    const http = application!.getHttpServer();
    const superAdmin = application!.get(SuperAdminService);

    // 1. Seed initial super_admin
    const bootstrap = await superAdmin.initializeSuperAdmin();
    expect(bootstrap.created).toBe(true);
    expect(bootstrap.temporaryPassword).toBeTruthy();

    // 2. Login with initial temporary password
    const loginRes = await request(http)
      .post('/api/auth/login')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .send({
        username: bootstrap.username,
        password: bootstrap.temporaryPassword,
        remember: false,
      })
      .expect(200);

    const adminCookie = extractCookies(loginRes.headers['set-cookie']);
    expect(adminCookie).toContain('sid=');
    expect(loginRes.body.data.mustChangePassword).toBe(true);
    expect(loginRes.body.data.user.isSuperAdmin).toBe(true);
    const initialAuthContext: string = loginRes.body.data.authContext;
    const adminUserId: string = loginRes.body.data.user.id;

    // 3. Blocked from normal APIs until password is changed
    const blockedRes = await request(http)
      .get('/api/users')
      .set('Cookie', adminCookie)
      .set('X-Auth-Context', initialAuthContext)
      .expect(403);
    expect(blockedRes.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // 4. Cross-origin state-changing request is rejected by CSRF guard
    await request(http)
      .post('/api/auth/change-password')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://evil.invalid')
      .set('Cookie', adminCookie)
      .set('X-Auth-Context', initialAuthContext)
      .send({
        currentPassword: bootstrap.temporaryPassword,
        newPassword: 'AdminPassword123',
      })
      .expect(403);

    // 5. Change password unlocks APIs and rotates authContext
    const changePwRes = await request(http)
      .post('/api/auth/change-password')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', adminCookie)
      .set('X-Auth-Context', initialAuthContext)
      .send({
        currentPassword: bootstrap.temporaryPassword,
        newPassword: 'AdminPassword123',
      })
      .expect(200);

    const rotatedCookie =
      extractCookies(changePwRes.headers['set-cookie']) || adminCookie;
    const rotatedAuthContext: string = changePwRes.body.data.authContext;
    expect(changePwRes.body.data.mustChangePassword).toBe(false);
    expect(rotatedAuthContext).toBeTruthy();

    const adminHeaders = {
      Cookie: rotatedCookie,
      'X-Auth-Context': rotatedAuthContext,
      Host: '127.0.0.1:3000',
      Origin: 'http://127.0.0.1:3000',
    };
    const aiId = randomUUID();
    const conversation = await request(http)
      .post('/api/ai/conversations')
      .set(adminHeaders)
      .send({ title: '部门管理' })
      .expect(201);
    const conversationPath =
      '/api/ai/conversations/' + String(conversation.body.data.id);
    const turn = {
      runId: aiId,
      mode: 'execute',
      tools: [
        {
          name: 'departments_transfer_members',
          risk: 'write',
          description: 'Transfer',
          parameters: { type: 'object' },
        },
      ],
    };
    const sendTurn = (input: object) =>
      request(http)
        .post(conversationPath + '/completions')
        .set(adminHeaders)
        .send({ ...turn, input })
        .expect(200);
    const firstTurn = await sendTurn({ kind: 'user', text: '调整研发部成员' });
    expect(firstTurn.text).toContain('event: tool-call');
    // AI modified: the SDK must request approval even though execution belongs to the browser.
    expect(firstTurn.text).toMatch(/"approvalId":"[^"]+"/);
    expect(firstTurn.text).not.toContain('model-private');
    const stepPath = '/api/ai/runs/' + aiId;
    const checkpoint = (status: string, fields: object = {}) =>
      request(http)
        .patch(stepPath)
        .set(adminHeaders)
        .send({
          kind: 'steps',
          steps: [{ status, callId: 'transfer1', ...fields }],
        });
    await checkpoint('succeeded').expect(409);
    await checkpoint('approved', {
      operationId: randomUUID(),
      approvalKey: 'a'.repeat(64),
    }).expect(200);
    await checkpoint('failed').expect(200);
    await checkpoint('succeeded', { output: { updatedCount: 1 } }).expect(200);
    const lastTurn = await sendTurn({ kind: 'resume' });
    expect(lastTurn.text).toContain('操作完成');
    const detail = await request(http)
      .get(conversationPath)
      .set(adminHeaders)
      .expect(200);
    expect(detail.text).not.toContain('model-private');
    expect(detail.body.data.messages[1]).toMatchObject({
      toolCallIds: ['transfer1'],
    });
    expect(detail.body.data.messages[1]).not.toHaveProperty('toolCalls');
    expect(detail.body.data.runs[0]).toMatchObject({
      status: 'completed',
      promptTokens: 40,
      summary: '操作完成',
    });
    const history = await request(http)
      .get('/api/ai/runs')
      .query({ q: '研发部', days: 7, toolName: 'departments_transfer_members' })
      .set(adminHeaders)
      .expect(200);
    expect(history.body.data.total).toBe(1);
    // AI modified: even a super administrator cannot read or mutate another account's run.
    const aiDatabase = application!.get(DataSource);
    const foreignOwner = randomUUID();
    await aiDatabase.query(
      'UPDATE ai_conversations SET account_id=$1 WHERE id=$2',
      [foreignOwner, conversation.body.data.id],
    );
    await aiDatabase.query('UPDATE ai_runs SET account_id=$1 WHERE id=$2', [
      foreignOwner,
      aiId,
    ]);
    await request(http).get(conversationPath).set(adminHeaders).expect(404);
    await request(http).delete(conversationPath).set(adminHeaders).expect(404);
    await request(http).get(stepPath).set(adminHeaders).expect(404);
    await checkpoint('rejected').expect(404);
    expect(
      (await request(http).get('/api/ai/runs').set(adminHeaders).expect(200))
        .body.data.total,
    ).toBe(0);
    await aiDatabase.query('DELETE FROM ai_conversations WHERE account_id=$1', [
      foreignOwner,
    ]);
    // AI modified: exercise both recovery choices through authenticated endpoints and persisted history.
    for (const resume of [false, true]) {
      const chat = await request(http)
        .post('/api/ai/conversations')
        .set(adminHeaders)
        .send({ title: '恢复' })
        .expect(201);
      const path = '/api/ai/conversations/' + String(chat.body.data.id);
      const runId = randomUUID();
      const generate = (input: object) =>
        request(http)
          .post(path + '/completions')
          .set(adminHeaders)
          .send({ ...turn, runId, input })
          .expect(200);
      const failed = await generate({
        kind: 'user',
        text: resume ? '中断用例 稍后重试' : '中断用例 停止',
      });
      expect(failed.text).toContain('event: error');
      const read = () => request(http).get(path).set(adminHeaders).expect(200);
      const partial = await read();
      expect(partial.body.data.runs[0].status).toBe('interrupted');
      expect(partial.body.data.messages[1].content).toBe('未完成的第一段');
      if (resume) {
        // AI modified: another disconnect before the first token must leave the earlier partial intact.
        const emptyRetry = await generate({ kind: 'resume' });
        expect(emptyRetry.text).toContain('event: error');
        expect((await read()).body.data.messages[1].content).toBe(
          '未完成的第一段',
        );
        await generate({ kind: 'resume' });
      } else
        await request(http)
          .patch('/api/ai/runs/' + runId)
          .set(adminHeaders)
          .send({ kind: 'cancel' })
          .expect(200);
      const saved = await read();
      expect(saved.body.data.messages).toHaveLength(2);
      expect(saved.body.data.messages[1].content).toBe(
        resume ? '重试成功' : '未完成的第一段',
      );
      expect(saved.body.data.runs[0].status).toBe(
        resume ? 'completed' : 'cancelled',
      );
      await request(http).delete(path).set(adminHeaders).expect(200);
    }
    const quotaChat = await request(http)
      .post('/api/ai/conversations')
      .set(adminHeaders)
      .send({ title: '用量上限' })
      .expect(201);
    const quotaPath =
      '/api/ai/conversations/' +
      String(quotaChat.body.data.id) +
      '/completions';
    const quotaRun = randomUUID();
    const ask = (mode: string) =>
      request(http)
        .post(quotaPath)
        .set(adminHeaders)
        .send({
          ...turn,
          runId: quotaRun,
          mode,
          input: { kind: 'user', text: '用量测试' },
        });
    await ask('read').expect(400);
    await aiDatabase.query(
      'UPDATE ai_usage_daily SET prompt_tokens=2000000 WHERE account_id=$1',
      [adminUserId],
    );
    await ask('execute').expect(429);
    await aiDatabase.query(
      'UPDATE ai_usage_daily SET prompt_tokens=0 WHERE account_id=$1',
      [adminUserId],
    );
    await ask('execute').expect(200);
    await aiDatabase.query('UPDATE ai_runs SET calls=30 WHERE id=$1', [
      quotaRun,
    ]);
    await request(http)
      .patch('/api/ai/runs/' + quotaRun)
      .set(adminHeaders)
      .send({
        kind: 'steps',
        steps: [{ callId: 'transfer1', status: 'rejected' }],
      })
      .expect(200);
    const limited = await request(http)
      .post(quotaPath)
      .set(adminHeaders)
      .send({ ...turn, runId: quotaRun, input: { kind: 'resume' } })
      .expect(200);
    expect(limited.text).toContain('"finish":"limit"');
    const jobList = await request(http)
      .get('/api/jobs')
      .set(adminHeaders)
      .expect(200);
    expect(jobList.body.data).toHaveLength(4);
    const jobsDatabase = application!.get(DataSource);
    const worker = application!.get(JobsService);
    const builtins = await worker.listJobs();
    const job = builtins.find((j) => j.code === 'cleanup_completed_writes')!;
    const jobPath = '/api/jobs/' + job.id;
    // AI modified: validate query filters through the actual guard, pipe and HTTP error filter.
    const badFilters = await request(http)
      .get(jobPath + '/runs?status=unknown&triggerType=unknown')
      .set(adminHeaders)
      .expect(400);
    expect(badFilters.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      message: '筛选条件无效',
      fieldErrors: { status: 'Invalid status', triggerType: 'Invalid trigger' },
    });
    const ambiguous = await request(http)
      .get('/api/users?roleId=a&roleId=b&departmentId=a&departmentId=b')
      .set(adminHeaders)
      .expect(400);
    expect(ambiguous.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      fieldErrors: {
        roleId: '请只提供一个筛选值',
        departmentId: '请只提供一个筛选值',
      },
    });
    // AI modified: unsafe offsets and invalid identifiers must be rejected before reaching PostgreSQL.
    for (const [path, field] of [
      ['/api/users?roleId=bad-id', 'roleId'],
      ['/api/users?departmentId=bad-id', 'departmentId'],
      ['/api/departments/all/users?page=1e30', 'page'],
      ['/api/departments/all/users?page=9007199254740991&pageSize=2', 'page'],
    ] as const) {
      const rejected = await request(http)
        .get(path)
        .set(adminHeaders)
        .expect(400);
      expect(rejected.body).toMatchObject({
        code: 'VALIDATION_FAILED',
        fieldErrors: { [field]: expect.any(String) },
      });
    }
    for (const write of [
      request(http).post('/api/users'),
      request(http).patch('/api/users/' + randomUUID()),
    ]) {
      const rejected = await write
        .set(adminHeaders)
        .send({
          username: 'invalid.role',
          displayName: 'Invalid',
          roleId: 'bad-id',
        })
        .expect(400);
      expect(rejected.body).toMatchObject({
        code: 'VALIDATION_FAILED',
        fieldErrors: { roleId: expect.any(String) },
      });
    }
    const invalidPeriod = await request(http)
      .get('/api/dashboard/overview?days=8')
      .set(adminHeaders)
      .expect(400);
    expect(invalidPeriod.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      message: '统计周期必须是 7 或 30 天',
    });
    expect(invalidPeriod.body).not.toHaveProperty('fieldErrors');
    expect(
      builtins.find((j) => j.code === 'cleanup_old_audit_logs')!.enabled,
    ).toBe(false);
    for (const path of ['/api/jobs', jobPath + '/runs'])
      await request(http).get(path).expect(401);
    await request(http).patch(jobPath).send({ enabled: false }).expect(401);
    await request(http)
      .post(jobPath + '/run')
      .expect(401);
    await request(http)
      .patch(jobPath)
      .set(adminHeaders)
      .set('X-Auth-Context', 'different')
      .send({ enabled: false })
      .expect(409);
    await request(http)
      .post(jobPath + '/run')
      .set(adminHeaders)
      .set('X-Auth-Context', 'different')
      .expect(409);
    expect(
      (
        await request(http)
          .patch(jobPath)
          .set(adminHeaders)
          .send({ cronExpression: 'bad' })
          .expect(400)
      ).body.code,
    ).toBe('INVALID_CRON_EXPRESSION');
    const saved = await request(http)
      .patch(jobPath)
      .set(adminHeaders)
      .send({ enabled: true, cronExpression: '*/15 * * * *', timeoutMs: 1000 })
      .expect(200);
    const originalNext = saved.body.data.nextRunAt;
    const connection = jobsDatabase.createQueryRunner();
    await connection.connect();
    try {
      await connection.query('SELECT pg_advisory_lock(176485,hashtext($1))', [
        job.id,
      ]);
      expect(
        (
          await request(http)
            .post(jobPath + '/run')
            .set(adminHeaders)
            .expect(409)
        ).body.code,
      ).toBe('JOB_ALREADY_RUNNING');
      await connection.query('SELECT pg_advisory_unlock(176485,hashtext($1))', [
        job.id,
      ]);
      await connection.startTransaction();
      await connection.query(
        'LOCK TABLE completed_writes IN ACCESS EXCLUSIVE MODE',
      );
      const timedOut = await request(http)
        .post(jobPath + '/run')
        .set(adminHeaders)
        .expect(201);
      expect(timedOut.body.data.errorMessage).toBe('TIMEOUT');
    } finally {
      if (connection.isTransactionActive)
        await connection.rollbackTransaction();
      await connection.release();
    }
    const insertReceipt = (age: number) =>
      jobsDatabase.query(
        "INSERT INTO completed_writes(account_id,operation,operation_id,fingerprint,resource_id,created_at) VALUES(gen_random_uuid(),'job-test',gen_random_uuid(),'test',gen_random_uuid(),now()-make_interval(days=>$1))",
        [age],
      );
    await insertReceipt(8);
    await insertReceipt(6);
    const cleaned = await request(http)
      .post(jobPath + '/run')
      .set(adminHeaders)
      .expect(201);
    expect(cleaned.body.data.resultJson.removed).toBe(1);
    expect(
      (await worker.listJobs())
        .find((j) => j.id === job.id)!
        .nextRunAt!.toISOString(),
    ).toBe(originalNext);
    expect(
      (
        await request(http)
          .get(jobPath + '/runs?status=success&triggerType=manual')
          .set(adminHeaders)
          .expect(200)
      ).body.data.records[0].id,
    ).toBe(cleaned.body.data.id);
    expect(
      await jobsDatabase.query(
        "SELECT action FROM audit_logs WHERE target_id=$1 AND action IN ('admin.job_updated','admin.job_triggered') GROUP BY action",
        [job.id],
      ),
    ).toHaveLength(2);
    const due = new Date(Date.now() - 60000);
    await jobsDatabase.query(
      'UPDATE scheduled_jobs SET next_run_at=$1 WHERE id=$2',
      [due, job.id],
    );
    await jobsDatabase.query(
      "INSERT INTO scheduled_job_runs(job_id,job_code,trigger_type,status,started_at) VALUES($1,$2,'schedule','running',now())",
      [job.id, job.code],
    );
    const rivals = await Promise.all([
      worker.execute(job.id, due),
      worker.execute(job.id, due),
    ]);
    expect(rivals.filter(Boolean)).toHaveLength(1);
    expect(await worker.execute(job.id, due)).toBeNull();
    expect(
      await jobsDatabase.query(
        "SELECT id FROM scheduled_job_runs WHERE job_id=$1 AND error_message='INTERRUPTED'",
        [job.id],
      ),
    ).toHaveLength(1);
    await jobsDatabase.query(
      "DELETE FROM completed_writes WHERE operation='job-test'",
    );
    // AI modified: the old idle deadline is close enough to matter; absolute expiry always wins.
    const oldIdleDeadline = Date.now() + 20_000;
    const absoluteDeadline = Date.now() + 300_000;
    await application!
      .get(DataSource)
      .query(
        "UPDATE sessions SET last_active_at = now() - interval '10 minutes', idle_expires_at = $2, absolute_expires_at = $3 WHERE auth_context = $1",
        [
          rotatedAuthContext,
          new Date(oldIdleDeadline),
          new Date(absoluteDeadline),
        ],
      );
    const rejectedPassword = await request(http)
      .post('/api/auth/verify-password')
      .set(adminHeaders)
      .send({ password: 'WrongPassword' })
      .expect(401);
    expect(rejectedPassword.body.code).toBe('INVALID_CREDENTIALS');
    await request(http)
      .post('/api/auth/verify-password')
      .set(adminHeaders)
      .set('X-Auth-Context', 'stale-workspace-context')
      .send({ password: 'AdminPassword123' })
      .expect(409);
    const sessionSnapshot = async () =>
      (
        await request(http)
          .get('/api/auth/session')
          .set(adminHeaders)
          .expect(200)
      ).body.data;
    await request(http)
      .get('/api/security/login-overview')
      .set(adminHeaders)
      .expect(200);
    expect((await sessionSnapshot()).expiresAt).toBe(oldIdleDeadline);
    const verification = await request(http)
      .post('/api/auth/verify-password')
      .set(adminHeaders)
      .send({ password: 'AdminPassword123' })
      .expect(200);
    expect(verification.body.data).toEqual({ verified: true });
    expect(verification.headers['set-cookie']).toBeUndefined();
    expect(await sessionSnapshot()).toMatchObject({
      authContext: rotatedAuthContext,
      expiresAt: absoluteDeadline,
    });
    const unlockFailures = await request(http)
      .get('/api/audit-logs?action=auth.unlock_screen&status=failure')
      .set(adminHeaders)
      .expect(200);
    expect(unlockFailures.body.data.records).toHaveLength(1);
    expect(unlockFailures.body.data.records[0].actorUserId).toBe(adminUserId);
    expect(JSON.stringify(unlockFailures.body)).not.toContain('WrongPassword');
    const snapshots = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(http).get('/api/system/monitor').set(adminHeaders).expect(200),
      ),
    );
    const snapshot = snapshots[0]!.body.data;
    expect(snapshots.map((response) => response.body.data)).toEqual(
      Array(4).fill(snapshot),
    );
    expect(
      (
        await request(http)
          .get('/api/system/monitor')
          .set(adminHeaders)
          .expect(200)
      ).body.data,
    ).toEqual(snapshot);
    expect(Date.parse(snapshot.capturedAt)).toBeGreaterThan(0);
    expect(snapshot.runtime).toMatchObject({
      nodeVersion: process.version,
      arch: process.arch,
      pid: process.pid,
      platform: process.platform,
    });
    expect(snapshot.runtime.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(snapshot.memory.heapUsedBytes).toBeGreaterThan(0);
    expect(snapshot.memory.heapTotalBytes).toBeGreaterThanOrEqual(
      snapshot.memory.heapUsedBytes,
    );
    expect(snapshot.memory.systemTotalBytes).toBeGreaterThanOrEqual(
      snapshot.memory.systemFreeBytes,
    );
    expect(snapshot.memory.rssBytes).toBeGreaterThan(0);
    expect(snapshot.cpu.cores).toBeGreaterThan(0);
    expect(snapshot.cpu.loadAverage).toHaveLength(3);
    expect(snapshot.database).toMatchObject({
      status: 'up',
      version: expect.any(String),
      tables: {
        users: 1,
        roles: expect.any(Number),
        activeSessions: 1,
        auditLogs: expect.any(Number),
        storedFiles: 0,
        departments: expect.any(Number),
      },
    });
    expect(snapshot.database.latencyMs).toBeGreaterThanOrEqual(0);
    expect(snapshot.database.databaseSizeBytes).toBeGreaterThan(0);
    expect(snapshot.database.activeConnections).toBeGreaterThan(0);
    expect(snapshot.storage).toEqual({
      driver: 'local',
      maxFileSizeMb: configuration.storage.maxFileSizeBytes / 1048576,
    });

    const editSite = (site: Record<string, string>) =>
      request(http).patch('/api/settings').set(adminHeaders).send({ site });
    await editSite({ footerText: 'New footer' }).expect(200);
    const missingLogo = await editSite({
      logoUrl: '/api/files/' + randomUUID() + '/content/',
    }).expect(400);
    expect(missingLogo.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      fieldErrors: { logoUrl: expect.any(String) },
    });
    await editSite({
      logoUrl: 'https://cdn.example.org/api/files/' + randomUUID() + '/content',
    }).expect(200);
    await editSite({ logoUrl: '', footerText: '' }).expect(200);
    const bundle = (
      await request(http).get('/api/settings').set(adminHeaders).expect(200)
    ).body.data;
    const invalidLabel = await request(http)
      .put('/api/settings')
      .set(adminHeaders)
      .send({
        ...bundle.settings,
        site: { ...bundle.settings.site, watermarkText: 'Internal\u0000Corp' },
      })
      .expect(400);
    expect(invalidLabel.body.code).toBe('VALIDATION_FAILED');
    const legacyBrand = {
      siteName: bundle.settings.site.siteName,
      siteEdition: bundle.settings.site.siteEdition,
      siteDescription: '',
      logoUrl: '',
      footerText: '',
    };
    expect(bundle.settings.site).toEqual(legacyBrand);
    expect(bundle.defaults.site).toEqual(legacyBrand);
    expect(bundle.settings.security.passwordMinLength).toBe(8);
    await request(http)
      .put('/api/settings')
      .set(adminHeaders)
      .send({
        ...bundle.settings,
        security: {
          ...bundle.settings.security,
          requirePasswordChangeOnFirstLogin: false,
        },
      })
      .expect(400);
    const extendedSave = await request(http)
      .put('/api/settings?include=watermark')
      .set(adminHeaders)
      .send({
        ...bundle.settings,
        site: {
          ...bundle.settings.site,
          siteName: 'Operations',
          watermarkEnabled: true,
          watermarkText: '  Internal  ',
        },
      })
      .expect(200);
    expect(extendedSave.body.data.settings.site.watermarkEnabled).toBe(true);
    expect(extendedSave.body.data.defaults.site.watermarkEnabled).toBe(false);
    const publicSite = (
      await request(http)
        .get('/api/settings/public?include=watermark')
        .expect(200)
    ).body.data;
    expect(publicSite).toMatchObject({
      siteName: 'Operations',
      watermarkEnabled: true,
      watermarkText: 'Internal',
    });
    // AI modified: same-group concurrent edits must preserve both fields and other groups' write history.
    const untouchedGroups = () =>
      jobsDatabase.query(
        "SELECT key, updated_by, updated_at::text, value_json FROM system_settings WHERE key IN ('security', 'upload') ORDER BY key",
      );
    const previousGroups = await untouchedGroups();
    expect(previousGroups).toHaveLength(2);
    const settingsPath = '/api/settings?include=watermark';
    await Promise.all([
      request(http)
        .patch(settingsPath)
        .set(adminHeaders)
        .send({ site: { footerText: 'Footer' } })
        .expect(200),
      request(http)
        .patch(settingsPath)
        .set(adminHeaders)
        .send({ site: { siteDescription: 'Description' } })
        .expect(200),
    ]);
    const editedSite = {
      ...publicSite,
      footerText: 'Footer',
      siteDescription: 'Description',
    };
    await request(http)
      .patch(settingsPath)
      .set(adminHeaders)
      .send({
        site: { footerText: 'Invalid batch' },
        security: { maxLoginFailures: 0 },
      })
      .expect(400);
    expect(
      (
        await request(http)
          .get('/api/settings/public?include=watermark')
          .expect(200)
      ).body.data,
    ).toEqual(editedSite);
    expect(await untouchedGroups()).toEqual(previousGroups);
    // A full settings form from an older frontend omits both optional fields.
    expect(
      (await request(http).get('/api/settings/public').expect(200)).body.data,
    ).toEqual({
      ...legacyBrand,
      siteName: 'Operations',
      footerText: 'Footer',
      siteDescription: 'Description',
      upload: bundle.settings.upload,
    });
    const legacySave = await request(http)
      .put('/api/settings')
      .set(adminHeaders)
      .send({
        ...bundle.settings,
        site: { ...legacyBrand, siteName: 'Operations' },
      })
      .expect(200);
    expect(legacySave.body.data.settings.site).toEqual({
      ...legacyBrand,
      siteName: 'Operations',
    });
    expect(legacySave.body.data.defaults.site).toEqual(legacyBrand);
    const current = await request(http)
      .get('/api/settings?include=watermark')
      .set(adminHeaders)
      .expect(200);
    expect(current.body.data.settings.site).toMatchObject({
      watermarkEnabled: true,
      watermarkText: 'Internal',
    });
    // Simulate a persisted site record created before the watermark policy existed.
    await application!
      .get(DataSource)
      .query(
        "UPDATE system_settings SET value_json = value_json - 'watermarkEnabled' - 'watermarkText' WHERE key = 'site'",
      );
    const previousSite = (
      await request(http)
        .get('/api/settings/public?include=watermark')
        .expect(200)
    ).body.data;
    expect(previousSite).toMatchObject({
      siteName: 'Operations',
      watermarkEnabled: false,
      watermarkText: '',
    });
    expect(publicSite.security).toBeUndefined();
    expect(publicSite.upload).toEqual(bundle.settings.upload);
    const overview = (
      await request(http)
        .get('/api/dashboard/overview?days=30')
        .set(adminHeaders)
        .expect(200)
    ).body.data;
    expect(overview.scope).toBe('global');
    expect(overview.activityTrend).toHaveLength(30);
    expect(overview.roleDistribution.length).toBeGreaterThan(0);
    // 6. Stale X-Auth-Context returns 409 AUTH_CONTEXT_MISMATCH
    const mismatchRes = await request(http)
      .get('/api/users')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', 'stale-auth-context')
      .expect(409);
    expect(mismatchRes.body.code).toBe('AUTH_CONTEXT_MISMATCH');

    // AI modified: omission, an explicit empty list and invalid input have distinct permission semantics.
    const blankRole = (
      await request(http)
        .post('/api/roles')
        .set(adminHeaders)
        .send({ code: 'no_grants', name: '无权限角色' })
        .expect(201)
    ).body.data;
    expect(blankRole.permissions).toEqual([]);
    const rolePath = '/api/roles/' + blankRole.id;
    const editGrants = (fields: Record<string, unknown>) =>
      request(http)
        .patch(rolePath)
        .set(adminHeaders)
        .send({ name: '编辑角色', ...fields });
    await editGrants({
      permissions: ['read:Components'],
      description: '保留说明',
    }).expect(200);
    for (const permissions of [null, '', ['invalid']]) {
      const rejected = await editGrants({ permissions }).expect(400);
      expect(rejected.body.fieldErrors.permissions).toBeTruthy();
    }
    expect((await editGrants({}).expect(200)).body.data).toMatchObject({
      permissions: [{ action: 'read', subject: 'Components' }],
      description: '保留说明',
    });
    expect(
      (await editGrants({ permissions: [] }).expect(200)).body.data.permissions,
    ).toEqual([]);
    const stats = (
      await request(http)
        .get('/api/dashboard/overview')
        .set(adminHeaders)
        .expect(200)
    ).body.data.roleDistribution;
    expect(stats).toContainEqual({
      roleCode: 'no_grants',
      roleName: '编辑角色',
      count: 0,
    });
    expect(stats[0].count).toBeGreaterThan(0);
    await request(http).delete(rolePath).set(adminHeaders).expect(200);

    // 7. Create a custom role
    const roleRes = await request(http)
      .post('/api/roles')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        code: 'qa_member',
        name: '测试成员',
        description: '集成测试角色',
        permissions: ['read:Components'],
      })
      .expect(201);
    const customRoleId: string = roleRes.body.data.id;

    const batchUser = {
      username: 'imported.one',
      displayName: 'Imported One',
      roleCode: 'qa_member',
    };
    const batchUsers = (
      await request(http)
        .post('/api/users/import')
        .set(adminHeaders)
        .send({ rows: [batchUser, { ...batchUser, rowNumber: 10 }] })
        .expect(201)
    ).body.data;
    expect(batchUsers.created).toBe(1);
    expect(batchUsers.errors[0].rowNumber).toBe(10);
    expect(batchUsers.credentials[0].temporaryPassword).toBeTruthy();
    const imported = (
      await request(http)
        .get('/api/users?keyword=imported.one')
        .set(adminHeaders)
        .expect(200)
    ).body.data.records[0];
    expect(imported.mustChangePassword).toBe(true);
    const policies = {
      ...bundle.settings,
      security: {
        ...bundle.settings.security,
        passwordMinLength: 20,
        sessionIdleTimeoutMinutes: 10,
        rememberMeDays: 2,
        maxLoginFailures: 1,
      },
      upload: { maxFileSizeMb: 1, allowedMimeTypes: ['image/png'] },
    };
    await request(http)
      .put('/api/settings')
      .set(adminHeaders)
      .send(policies)
      .expect(200);
    const credentials = {
      username: batchUser.username,
      password: batchUsers.credentials[0].temporaryPassword,
    };
    const ordinary = await request(http)
      .post('/api/auth/login')
      .set('Origin', adminHeaders.Origin)
      .set('Host', adminHeaders.Host)
      .send({ ...credentials, remember: false })
      .expect(200);
    expect(ordinary.body.data.expiresAt - Date.now()).toBeGreaterThan(
      9 * 60_000,
    );
    expect(ordinary.body.data.expiresAt - Date.now()).toBeLessThanOrEqual(
      10 * 60_000,
    );
    const remembered = await request(http)
      .post('/api/auth/login')
      .set('Origin', adminHeaders.Origin)
      .set('Host', adminHeaders.Host)
      .send({ ...credentials, remember: true })
      .expect(200);
    expect(remembered.body.data.expiresAt - Date.now()).toBeGreaterThan(
      47 * 3600000,
    );
    const userHeaders = {
      ...adminHeaders,
      Cookie: extractCookies(ordinary.headers['set-cookie']),
      'X-Auth-Context': ordinary.body.data.authContext,
    };
    const short = await request(http)
      .post('/api/auth/change-password')
      .set(userHeaders)
      .send({
        currentPassword: credentials.password,
        newPassword: 'ShortPassword123',
      })
      .expect(400);
    expect(short.body.code).toBe('WEAK_PASSWORD');
    await request(http)
      .post('/api/auth/login')
      .set('Origin', adminHeaders.Origin)
      .set('Host', adminHeaders.Host)
      .send({ ...credentials, password: 'wrong' })
      .expect(401);
    await request(http)
      .post('/api/auth/login')
      .set('Origin', adminHeaders.Origin)
      .set('Host', adminHeaders.Host)
      .send(credentials)
      .expect(429);
    const locks = (
      await request(http)
        .get('/api/security/login-overview')
        .set(adminHeaders)
        .expect(200)
    ).body.data;
    expect(locks.accounts).toContainEqual(
      expect.objectContaining({ userId: imported.id, locked: true }),
    );
    await request(http)
      .post('/api/security/login-locks/' + imported.id + '/unlock')
      .set(adminHeaders)
      .expect(201);
    await request(http)
      .post('/api/auth/login')
      .set('Origin', adminHeaders.Origin)
      .set('Host', adminHeaders.Host)
      .send(credentials)
      .expect(200);
    await request(http)
      .post('/api/files/upload')
      .set(adminHeaders)
      .attach('file', Buffer.from('example'), {
        filename: 'example.txt',
        contentType: 'text/plain',
      })
      .expect(400);
    await request(http)
      .put('/api/settings')
      .set(adminHeaders)
      .send(bundle.defaults)
      .expect(200);
    await request(http)
      .delete('/api/users/' + imported.id)
      .set(adminHeaders)
      .expect(200);
    // 8. Create a non-super-admin user assigned to custom role
    const createUserRes = await request(http)
      .post('/api/users')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        username: 'member.one',
        displayName: '普通成员',
        email: 'member@example.com',
        roleId: customRoleId,
        enabled: true,
      })
      .expect(201);
    const memberId: string = createUserRes.body.data.user.id;
    const memberTempPassword: string =
      createUserRes.body.data.temporaryPassword;
    expect(memberTempPassword).toBeTruthy();

    // 9. Role in use cannot be deleted (409)
    await request(http)
      .delete(`/api/roles/${customRoleId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(409);

    // 10. Non-super-admin signs in, changes password, and gets 403 on /api/users & /api/roles
    const memberLoginRes = await request(http)
      .post('/api/auth/login')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .send({
        username: 'member.one',
        password: memberTempPassword,
        remember: false,
      })
      .expect(200);
    const memberCookie = extractCookies(memberLoginRes.headers['set-cookie']);
    const memberCtx: string = memberLoginRes.body.data.authContext;

    const memberPwRes = await request(http)
      .post('/api/auth/change-password')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', memberCookie)
      .set('X-Auth-Context', memberCtx)
      .send({
        currentPassword: memberTempPassword,
        newPassword: 'MemberPassword123',
      })
      .expect(200);
    const memberCookie2 =
      extractCookies(memberPwRes.headers['set-cookie']) || memberCookie;
    const memberCtx2: string = memberPwRes.body.data.authContext;
    const memberHeaders = {
      ...adminHeaders,
      Cookie: memberCookie2,
      'X-Auth-Context': memberCtx2,
    };
    await request(http).get('/api/jobs').set(memberHeaders).expect(403);
    await request(http)
      .get(jobPath + '/runs')
      .set(memberHeaders)
      .expect(403);
    await request(http)
      .patch(jobPath)
      .set(memberHeaders)
      .send({ enabled: false })
      .expect(403);
    await request(http)
      .post(jobPath + '/run')
      .set(memberHeaders)
      .expect(403);
    await request(http)
      .get('/api/system/monitor')
      .set(memberHeaders)
      .expect(403);
    // AI modified: assert the shared account window, concurrent threshold and session-specific revocation.
    await request(http)
      .put('/api/settings')
      .set(adminHeaders)
      .send({
        ...bundle.defaults,
        security: { ...bundle.defaults.security, maxLoginFailures: 2 },
      })
      .expect(200);
    const memberLogin = (password: string) =>
      request(http)
        .post('/api/auth/login')
        .set('Origin', adminHeaders.Origin)
        .set('Host', adminHeaders.Host)
        .send({ username: 'member.one', password });
    const secondSession = await memberLogin('MemberPassword123').expect(200);
    const secondHeaders = {
      ...memberHeaders,
      Cookie: extractCookies(secondSession.headers['set-cookie']),
      'X-Auth-Context': secondSession.body.data.authContext,
    };
    const verifyMember = (password: string) =>
      request(http)
        .post('/api/auth/verify-password')
        .set(secondHeaders)
        .send({ password });
    const adminUnlock = () =>
      request(http)
        .post('/api/security/login-locks/' + memberId + '/unlock')
        .set(adminHeaders)
        .expect(201);
    await memberLogin('wrong').expect(401);
    await memberLogin('wrong').expect(401);
    expect(
      (await verifyMember('MemberPassword123').expect(429)).body.code,
    ).toBe('LOGIN_RETRY_LATER');
    await adminUnlock();
    await memberLogin('wrong').expect(401);
    await verifyMember('MemberPassword123').expect(200);
    const attempts = await Promise.all([
      verifyMember('wrong'),
      verifyMember('wrong'),
    ]);
    expect(
      attempts.map((attempt) => attempt.status).sort((a, b) => a - b),
    ).toEqual([401, 429]);
    expect(
      (
        await request(http)
          .get('/api/security/login-overview')
          .set(adminHeaders)
      ).body.data.accounts,
    ).toContainEqual(
      expect.objectContaining({
        userId: memberId,
        locked: true,
        failedCount: 2,
      }),
    );
    const failures = await request(http)
      .get(
        '/api/security/failed-logins?keyword=member.one&reason=INVALID_CREDENTIALS',
      )
      .set(adminHeaders)
      .expect(200);
    expect(
      failures.body.data.records.filter(
        (log: { action: string }) => log.action === 'auth.unlock_screen',
      ),
    ).toHaveLength(2);
    expect(
      (
        await request(http)
          .get('/api/auth/session')
          .set(secondHeaders)
          .expect(200)
      ).body.data,
    ).toBeNull();
    expect(
      (
        await request(http)
          .get('/api/auth/session')
          .set(memberHeaders)
          .expect(200)
      ).body.data.authContext,
    ).toBe(memberCtx2);
    await memberLogin('MemberPassword123').expect(429);
    await adminUnlock();
    await request(http)
      .put('/api/settings')
      .set(adminHeaders)
      .send(bundle.defaults)
      .expect(200);
    // Keep the session row intact to exercise the guard's enabled-account check independently of revocation.
    const database = application!.get(DataSource);
    await database.query('UPDATE users SET enabled = false WHERE id = $1', [
      memberId,
    ]);
    try {
      await request(http)
        .post('/api/auth/verify-password')
        .set(memberHeaders)
        .send({ password: 'MemberPassword123' })
        .expect(401);
    } finally {
      await database.query('UPDATE users SET enabled = true WHERE id = $1', [
        memberId,
      ]);
    }
    await request(http)
      .post('/api/security/login-locks/' + memberId + '/unlock')
      .set(memberHeaders)
      .expect(403);
    await request(http)
      .post('/api/users/import')
      .set(memberHeaders)
      .send({ rows: [] })
      .expect(403);
    await request(http)
      .post('/api/dicts/types/unknown/items/import')
      .set(memberHeaders)
      .send({ rows: [] })
      .expect(403);
    const personal = (
      await request(http)
        .get('/api/dashboard/overview')
        .set('Cookie', memberCookie2)
        .set('X-Auth-Context', memberCtx2)
        .expect(200)
    ).body.data;
    expect(personal.scope).toBe('personal');
    expect(personal.roleDistribution).toEqual([]);
    expect(personal.deviceDistribution).toHaveLength(1);
    await request(http)
      .patch('/api/settings')
      .set(memberHeaders)
      .send({ site: { footerText: 'Member' } })
      .expect(403);
    await request(http)
      .get('/api/settings')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(403);

    await request(http)
      .get('/api/users')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(403);

    await request(http)
      .get('/api/roles')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(403);

    await request(http)
      .get('/api/sessions')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(403);

    await request(http)
      .get('/api/audit-logs')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(403);

    await request(http)
      .get('/api/dicts/types')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(403);

    for (const route of [
      '/api/admin/announcements',
      '/api/admin/announcements/recipients/users',
    ]) {
      await request(http)
        .get(route)
        .set('Cookie', memberCookie2)
        .set('X-Auth-Context', memberCtx2)
        .expect(403);
    }

    await request(http)
      .patch(`/api/roles/${customRoleId}`)
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        name: '测试成员',
        permissions: ['read:Components', 'manage:Announcement'],
      })
      .expect(200);

    await request(http)
      .get('/api/users?keyword=member.one')
      .set(adminHeaders)
      .expect(200)
      .expect(({ body }) =>
        expect(body.data.records[0]).toMatchObject({
          id: memberId,
          roleName: '测试成员',
        }),
      );
    await request(http)
      .get('/api/admin/announcements/recipients/roles?page=2&pageSize=1')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.records).toEqual([
          { value: customRoleId, label: '测试成员' },
        ]);
      });

    await request(http)
      .get('/api/admin/announcements/recipients/users?keyword=member.one')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.records).toEqual([
          { value: memberId, label: '普通成员 (member.one)' },
        ]);
      });

    // Non-super-admin cannot list all files, but CAN upload and download a file
    await request(http)
      .get('/api/files')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(403);

    // Non-admin without manage:Department cannot create a department (403), but CAN read enabled tree (200)
    await request(http)
      .post('/api/departments')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .send({ code: 'blocked_dept', name: '无权创建' })
      .expect(403);

    const deptTreeRes = await request(http)
      .get('/api/departments/tree')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(200);
    expect(deptTreeRes.body.data.length).toBeGreaterThanOrEqual(1);
    const hqDeptId: string = deptTreeRes.body.data[0].id;

    // Invalid leaderUserId rejected with 400 LEADER_USER_NOT_FOUND
    await request(http)
      .post('/api/departments')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        parentId: hqDeptId,
        code: 'bad_leader_dept',
        name: '无效负责人部门',
        leaderUserId: '00000000-0000-0000-0000-000000000099',
        leaderName: '',
        sortOrder: 99,
        enabled: true,
        description: '',
      })
      .expect(400);

    // Super admin creates a parent + child department with real leaderUserId, checks cycle prevention (400) and child delete protection (409)
    const createdParentDept = await request(http)
      .post('/api/departments')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        parentId: hqDeptId,
        code: 'qa_center',
        name: '质量保障部',
        leaderUserId: memberId,
        leaderName: '',
        sortOrder: 40,
        enabled: true,
        description: '集成测试部门',
      })
      .expect(201);
    const qaDeptId: string = createdParentDept.body.data.id;
    expect(createdParentDept.body.data.leaderUserId).toBe(memberId);
    expect(createdParentDept.body.data.leader?.id).toBe(memberId);

    const createdChildDept = await request(http)
      .post('/api/departments')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        parentId: qaDeptId,
        code: 'qa_auto',
        name: '自动化测试组',
        leaderName: '组长',
        sortOrder: 10,
        enabled: true,
        description: '',
      })
      .expect(201);
    const qaAutoDeptId: string = createdChildDept.body.data.id;

    // AI modified: a stale move dialog sends no editable details, including the legacy leader name.
    for (const parentId of [null, qaDeptId]) {
      const moved = await request(http)
        .patch(`/api/departments/${qaAutoDeptId}`)
        .set('Host', '127.0.0.1:3000')
        .set('Origin', 'http://127.0.0.1:3000')
        .set('Cookie', rotatedCookie)
        .set('X-Auth-Context', rotatedAuthContext)
        .send({ parentId })
        .expect(200);
      expect(moved.body.data).toMatchObject({
        parentId,
        name: '自动化测试组',
        leaderName: '组长',
        sortOrder: 10,
        enabled: true,
      });
    }

    // Transfer member into child department, verify includeChildren=0 vs 1 and totalUserCount
    const transferId = randomUUID();
    const assignMemberRes = await request(http)
      .post('/api/departments/members/transfer')
      .set('X-Operation-Id', transferId)
      .set('X-AI-Run-Id', aiId)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        userIds: [memberId],
        targetDepartmentId: qaAutoDeptId,
      })
      .expect(201);
    expect(assignMemberRes.body.data.updatedCount).toBe(1);

    const repeatTransfer = (targetDepartmentId: string) =>
      request(http)
        .post('/api/departments/members/transfer')
        .set(adminHeaders)
        .set('X-Operation-Id', transferId)
        .send({ userIds: [memberId], targetDepartmentId });
    expect((await repeatTransfer(qaAutoDeptId).expect(201)).body.data).toEqual(
      assignMemberRes.body.data,
    );
    await repeatTransfer(qaDeptId).expect(409);
    expect(
      await jobsDatabase.query(
        "SELECT id FROM audit_logs WHERE detail->>'aiRunId'=$1",
        [aiId],
      ),
    ).toHaveLength(1);
    const directOnlyMembers = await request(http)
      .get(`/api/departments/${qaDeptId}/users?includeChildren=0`)
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);
    expect(directOnlyMembers.body.data.total).toBe(0);

    const subtreeMembers = await request(http)
      .get(`/api/departments/${qaDeptId}/users?includeChildren=1`)
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);
    expect(
      subtreeMembers.body.data.records.some(
        (u: { id: string }) => u.id === memberId,
      ),
    ).toBe(true);

    // Reorder qaDeptId up among siblings under hqDeptId
    await request(http)
      .patch(`/api/departments/${qaDeptId}/reorder`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({ direction: 'up' })
      .expect(200);

    // Remove member from department (unassign) and verify unassigned endpoint
    await request(http)
      .post('/api/departments/members/transfer')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        userIds: [memberId],
        targetDepartmentId: null,
      })
      .expect(201);

    const unassignedRes = await request(http)
      .get('/api/departments/unassigned/users')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);
    expect(
      unassignedRes.body.data.records.some(
        (u: { id: string }) => u.id === memberId,
      ),
    ).toBe(true);

    // Cycle prevention: moving parent under its own child -> 400
    await request(http)
      .patch(`/api/departments/${qaDeptId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        parentId: qaAutoDeptId,
        name: '质量保障部',
        leaderName: '测试负责人',
        sortOrder: 40,
        enabled: true,
        description: '',
      })
      .expect(400);

    // Deleting parent while child exists -> 409 DEPARTMENT_HAS_CHILDREN
    await request(http)
      .delete(`/api/departments/${qaDeptId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(409);

    // Clean up child then parent
    await request(http)
      .delete(`/api/departments/${qaAutoDeptId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);
    await request(http)
      .delete(`/api/departments/${qaDeptId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

    const uploadOperation = randomUUID();
    const upload = (content = 'hello storage world') =>
      request(http)
        .post('/api/files/upload')
        .set('Host', '127.0.0.1:3000')
        .set('Origin', 'http://127.0.0.1:3000')
        .set('Cookie', memberCookie2)
        .set('X-Auth-Context', memberCtx2)
        .set('X-Operation-Id', uploadOperation)
        .attach('file', Buffer.from(content, 'utf8'), {
          filename: 'hello.txt',
          contentType: 'text/plain',
        });
    const [uploadedFileRes, repeatedFile] = await Promise.all([
      upload().expect(201),
      upload().expect(201),
    ]);
    expect(repeatedFile.body.data.id).toBe(uploadedFileRes.body.data.id);
    await upload('different bytes').expect(409);
    const uploadedFileId: string = uploadedFileRes.body.data.id;
    expect(uploadedFileRes.body.data.originalName).toBe('hello.txt');
    expect(uploadedFileRes.body.data.category).toBe('document');

    // Disallowed MIME type rejected with 400
    await request(http)
      .post('/api/files/upload')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .attach('file', Buffer.from('<svg></svg>', 'utf8'), {
        filename: 'xss.svg',
        contentType: 'image/svg+xml',
      })
      .expect(400);

    // Spoofed MIME type whose magic bytes do not match image/png is rejected with 400
    const spoofedPng = await request(http)
      .post('/api/files/upload')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .attach('file', Buffer.from('<script>alert(1)</script>', 'utf8'), {
        filename: 'fake.png',
        contentType: 'image/png',
      })
      .expect(400);
    expect(spoofedPng.body.code).toBe('FILE_TYPE_NOT_ALLOWED');

    // Payload exceeding configured STORAGE_MAX_FILE_SIZE_MB is rejected at Multer layer with 413
    const oversizedUpload = await request(http)
      .post('/api/files/upload')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .attach('file', Buffer.alloc(10 * 1024 * 1024 + 1, 0x61), {
        filename: 'too-large.txt',
        contentType: 'text/plain',
      })
      .expect(413);
    expect(oversizedUpload.body.code).toBe('FILE_TOO_LARGE');

    // LIKE wildcards in keyword search are matched literally rather than matching all records
    const wildcardUsers = await request(http)
      .get('/api/users?keyword=%25')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);
    expect(wildcardUsers.body.data.total).toBe(0);

    // Unauthenticated file content request must still be rejected with 401
    await request(http).get(`/api/files/${uploadedFileId}/content`).expect(401);

    // Authenticated browser <img>/<a> request (session cookie only, no X-Auth-Context header)
    const downloadedRes = await request(http)
      .get(`/api/files/${uploadedFileId}/content?download=1`)
      .set('Cookie', memberCookie2)
      .expect(200);
    expect(downloadedRes.headers['x-content-type-options']).toBe('nosniff');
    expect(downloadedRes.text).toBe('hello storage world');
    // AI modified: an explicit app context still protects a file preview if another tab switches accounts.
    const fileContent = () =>
      request(http)
        .get('/api/files/' + uploadedFileId + '/content')
        .set('Cookie', memberCookie2);
    await fileContent()
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('AUTH_CONTEXT_MISMATCH'));
    await fileContent().set('X-Auth-Context', memberCtx2).expect(200);

    // Member updates own profile with valid in-app avatarUrl and queries own activity
    await request(http)
      .patch('/api/auth/profile')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .send({
        displayName: 'Member One',
        email: 'member1@example.com',
        avatarUrl: 'https://evil.example/xss.png',
      })
      .expect(400);

    await request(http)
      .patch('/api/auth/profile')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .send({
        displayName: 'Member One',
        avatarUrl: uploadedFileRes.body.data.url,
      })
      .expect(400);
    const avatar = await request(http)
      .post('/api/files/upload')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .attach(
        'file',
        Buffer.from(
          'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
          'base64',
        ),
        {
          filename: 'avatar.gif',
          contentType: 'image/gif',
        },
      )
      .expect(201);

    const updatedProfileRes = await request(http)
      .patch('/api/auth/profile')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .send({
        displayName: 'Member One',
        email: 'member1@example.com',
        avatarUrl: avatar.body.data.url,
      })
      .expect(200);
    expect(updatedProfileRes.body.data.user.avatarUrl).toBe(
      avatar.body.data.url,
    );
    await request(http)
      .get(avatar.body.data.url)
      .set('Cookie', memberCookie2)
      .expect(200)
      .expect('Content-Type', /image\/gif/);

    const memberActivityRes = await request(http)
      .get('/api/auth/activity?page=1&pageSize=10')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(200);
    expect(
      (memberActivityRes.body.data.records as Array<{ action: string }>).some(
        (entry) => entry.action === 'auth.profile_updated',
      ),
    ).toBe(true);

    // Super admin lists files and deletes the uploaded file (also recorded in audit logs)
    const adminFilesList = await request(http)
      .get('/api/files?page=1&pageSize=10')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);
    expect(
      (adminFilesList.body.data.records as Array<{ id: string }>).some(
        (item) => item.id === uploadedFileId,
      ),
    ).toBe(true);

    await request(http)
      .delete(`/api/files/${uploadedFileId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

    // AI modified: an active avatar is protected until the owner unlinks it.
    const resourceGet = (path: string) =>
      request(http)
        .get(path)
        .set('Cookie', rotatedCookie)
        .set('X-Auth-Context', rotatedAuthContext);
    // AI modified: exercise the actual worker and require a private, downloadable report.
    const createdTask = await request(http)
      .post('/api/tasks/resource-export')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(201);
    const taskId: string = createdTask.body.data.id;
    for (let attempt = 0; attempt < 50; attempt++) {
      const status = await resourceGet('/api/tasks').expect(200);
      if (status.body.data[0]?.status === 'completed') break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const report = await resourceGet(`/api/tasks/${taskId}/download`).expect(
      200,
    );
    expect((report.body as Buffer).toString()).toContain(avatar.body.data.id);
    await vi.waitFor(async () => {
      const notices = await database.query(
        "SELECT 1 FROM user_notifications WHERE user_id = $1 AND link_url = '/system/tasks' AND title = '资源清单已生成'",
        [adminUserId],
      );
      expect(notices).toHaveLength(1);
    });
    await request(http)
      .get(`/api/tasks/${taskId}/download`)
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(403);
    // AI modified: only failed jobs can retry, and cancellation must not overwrite a finished output.
    const taskPost = (path: string) =>
      request(http)
        .post('/api/tasks/' + path)
        .set('Cookie', rotatedCookie)
        .set('X-Auth-Context', rotatedAuthContext);
    await taskPost(taskId + '/cancel').expect(409);
    const failedId = randomUUID();
    await database.query(
      "INSERT INTO background_tasks(id,owner_id,status) SELECT $1,owner_id,'failed' FROM background_tasks WHERE id=$2",
      [failedId, taskId],
    );
    await taskPost(failedId + '/retry').expect(201);
    await taskPost(failedId + '/cancel').expect(201);
    await resourceGet('/api/tasks/' + failedId + '/download').expect(409);
    // AI modified: reject ambiguous filters before a repeated parameter reaches string parsing.
    const repeated = await resourceGet(
      '/api/files?kind=image&kind=audio&usage=used&usage=unused&id=a&id=b',
    ).expect(400);
    expect(repeated.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      message: '文件筛选参数无效',
      fieldErrors: {
        kind: expect.any(String),
        usage: expect.any(String),
        id: expect.any(String),
      },
    });
    const summary = await resourceGet('/api/files/summary').expect(200);
    expect(summary.body.data.total).toBeGreaterThan(summary.body.data.unused);
    // AI modified: picker lookups and cleanup must agree on a referenced file.
    const lookup = '/api/files?kind=image&id=' + avatar.body.data.id;
    const used = await resourceGet(lookup + '&usage=used').expect(200);
    expect(used.body.data.records).toMatchObject([
      { id: avatar.body.data.id, referenceCount: 1 },
    ]);
    const unused = await resourceGet(lookup + '&usage=unused').expect(200);
    expect(unused.body.data.total).toBe(0);
    const references = await resourceGet(
      `/api/files/${avatar.body.data.id}/references`,
    ).expect(200);
    expect(references.body.data[0].kind).toBe('avatar');
    await request(http)
      .delete(`/api/files/${avatar.body.data.id}`)
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(409);
    await request(http)
      .patch('/api/auth/profile')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .send({
        displayName: 'Member One',
        email: 'member1@example.com',
        avatarUrl: null,
      })
      .expect(200);
    // AI modified: copied links alone must block cleanup after the avatar is unlinked.
    const [siteBeforeLogoTest]: { value_json: Record<string, unknown> }[] =
      await database.query(
        "SELECT value_json FROM system_settings WHERE key='site'",
      );
    try {
      const path = `/api/files/${avatar.body.data.id}/content`;
      // AI modified: same UUID on another host must not mark a local file as in use.
      await editSite({ logoUrl: 'https://cdn.example.org' + path }).expect(200);
      await editSite({ footerText: 'Different footer' }).expect(200);
      expect(
        (await resourceGet(lookup + '&usage=unused').expect(200)).body.data
          .total,
      ).toBe(1);
      await resourceGet(path + '/').expect(200);
      for (const logoUrl of [
        path + '/',
        'https://127.0.0.1:3000' + path + '/?v=1#logo',
      ]) {
        await editSite({ logoUrl }).expect(200);
        expect(
          (await resourceGet(lookup).expect(200)).body.data.records[0]
            .referenceCount,
        ).toBe(1);
        await request(http)
          .delete('/api/files/' + avatar.body.data.id)
          .set(adminHeaders)
          .expect(409);
      }
      for (const url of [
        path + '#logo',
        'https://admin.example.org' + path + '?v=1#logo',
      ]) {
        await database.query(
          "UPDATE system_settings SET value_json=jsonb_set(value_json,'{logoUrl}',to_jsonb($1::text)) WHERE key='site'",
          [url],
        );
        expect(
          (await resourceGet(lookup + '&usage=unused').expect(200)).body.data
            .total,
        ).toBe(0);
        await request(http)
          .delete(`/api/files/${avatar.body.data.id}`)
          .set('Cookie', rotatedCookie)
          .set('X-Auth-Context', rotatedAuthContext)
          .expect(409);
      }
    } finally {
      await database.query(
        "UPDATE system_settings SET value_json=$1 WHERE key='site'",
        [siteBeforeLogoTest!.value_json],
      );
    }
    await request(http)
      .delete(`/api/files/${avatar.body.data.id}`)
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

    // AI modified: a misspelt scope must never create an announcement or any recipient records.
    const invalidTitle = 'invalid-' + randomUUID();
    for (const [audience, field] of [
      [{ targetScope: 'user', targetIds: [randomUUID()] }, 'targetScope'],
      [{ targetScope: '', targetIds: [randomUUID()] }, 'targetScope'],
      [{ targetScope: null, targetIds: [] }, 'targetScope'],
      [{ targetIds: [randomUUID()] }, 'targetScope'],
      [{ targetScopes: 'users', targetIds: [randomUUID()] }, 'targetScope'],
      [{ targetScope: 'all', targetIds: [randomUUID()] }, 'targetScope'],
      [{ targetScope: 'roles', targetIds: ['unregistered'] }, 'targetIds'],
      [{ targetScope: 'users', targetIds: [randomUUID(), 42] }, 'targetIds'],
    ] as const) {
      const rejected = await request(http)
        .post('/api/admin/announcements')
        .set(adminHeaders)
        .set('X-Operation-Id', randomUUID())
        .send({
          title: invalidTitle,
          content: 'invalid',
          ...audience,
        })
        .expect(400);
      expect(rejected.body).toMatchObject({
        code: 'VALIDATION_FAILED',
        fieldErrors: { [field]: expect.any(String) },
      });
    }
    expect(
      await database.query(
        'SELECT id FROM announcements WHERE title=$1 UNION ALL SELECT id FROM user_notifications WHERE title=$1',
        [invalidTitle],
      ),
    ).toEqual([]);

    // Super admin publishes an announcement to all active users
    const publicationId = randomUUID();
    const publish = () =>
      request(http)
        .post('/api/admin/announcements')
        .set('X-Operation-Id', publicationId)
        .set('Host', '127.0.0.1:3000')
        .set('Origin', 'http://127.0.0.1:3000')
        .set('Cookie', rotatedCookie)
        .set('X-Auth-Context', rotatedAuthContext)
        .send({
          title: 'v1.2 版本发布通知',
          content: '站内通知中心已正式上线。',
          category: 'release',
          targetScope: 'all',
          targetIds: [],
          linkUrl: '/notifications',
        });
    const [publishedAnnouncement, duplicate] = await Promise.all([
      publish().expect(201),
      publish().expect(201),
    ]);
    expect(duplicate.body.data.id).toBe(publishedAnnouncement.body.data.id);
    for (const [cookie, context, expected] of [
      [rotatedCookie, rotatedAuthContext, true],
      [memberCookie2, memberCtx2, false],
    ] as const) {
      const receipt = await request(http)
        .get(`/api/auth/write-receipts/publish-announcement/${publicationId}`)
        .set('Cookie', cookie)
        .set('X-Auth-Context', context)
        .expect(200);
      expect(receipt.body.data).toBe(expected);
    }
    const announcementId: string = publishedAnnouncement.body.data.id;
    expect(
      publishedAnnouncement.body.data.recipientCount,
    ).toBeGreaterThanOrEqual(2);

    // Member receives unread notification, reads it, and readCount updates on admin side
    // Make the session eligible for activity renewal and verify that polling leaves it alone.
    const db = application!.get(DataSource);
    const inboxCount = await db.query(
      'SELECT COUNT(*)::int AS count FROM user_notifications WHERE announcement_id = $1',
      [announcementId],
    );
    expect(inboxCount[0].count).toBe(
      publishedAnnouncement.body.data.recipientCount,
    );
    const idleDeadline = new Date(Date.now() + 60 * 60_000);
    await db.query(
      `UPDATE sessions SET last_active_at = now() - interval '10 minutes',
       idle_expires_at = $2 WHERE auth_context = $1`,
      [memberCtx2, idleDeadline],
    );
    const memberUnreadBefore = await request(http)
      .get('/api/notifications/unread-count')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(200);
    expect(memberUnreadBefore.body.data.unreadCount).toBeGreaterThanOrEqual(1);

    const [afterPoll] = await db.query(
      'SELECT idle_expires_at FROM sessions WHERE auth_context = $1',
      [memberCtx2],
    );
    expect(afterPoll.idle_expires_at).toEqual(idleDeadline);

    const memberInbox = await request(http)
      .get(
        '/api/notifications?status=unread&category=release&page=1&pageSize=10',
      )
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(200);
    const receivedNotification = (
      memberInbox.body.data.records as Array<{
        id: string;
        announcementId: string | null;
      }>
    ).find((item) => item.announcementId === announcementId);
    expect(receivedNotification).toBeDefined();

    await request(http)
      .post(`/api/notifications/${receivedNotification!.id}/read`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(201);

    const adminAnnouncements = await request(http)
      .get('/api/admin/announcements?page=1&pageSize=10')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);
    const listedAnnouncement = (
      adminAnnouncements.body.data.records as Array<{
        id: string;
        readCount: number;
      }>
    ).find((item) => item.id === announcementId);
    expect(listedAnnouncement?.readCount).toBe(1);

    // Super admin deletes announcement -> cascades out of member inbox
    await request(http)
      .delete(`/api/admin/announcements/${announcementId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

    const memberInboxAfterDelete = await request(http)
      .get('/api/notifications?page=1&pageSize=10')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(200);
    expect(
      (
        memberInboxAfterDelete.body.data.records as Array<{
          announcementId: string | null;
        }>
      ).some((item) => item.announcementId === announcementId),
    ).toBe(false);

    // Non-super-admin CAN read enabled dictionary options for business forms
    const memberDictOpts = await request(http)
      .get('/api/dicts/options/priority_level')
      .set('Cookie', memberCookie2)
      .set('X-Auth-Context', memberCtx2)
      .expect(200);
    expect(memberDictOpts.body.data.length).toBeGreaterThanOrEqual(3);

    // Super admin creates a dict type + item, verifies 409 on non-empty delete, then cleans up
    const createdDictType = await request(http)
      .post('/api/dicts/types')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        code: 'order_channel',
        name: '订单来源',
        description: '测试字典',
        enabled: true,
      })
      .expect(201);
    const dictTypeId: string = createdDictType.body.data.id;
    const itemImportPath = '/api/dicts/types/' + dictTypeId + '/items/import';
    const batchItems = (
      await request(http)
        .post(itemImportPath)
        .set(adminHeaders)
        .send({
          rows: [
            { label: 'Imported', value: 'imported' },
            { label: 'Duplicate', value: 'imported' },
          ],
        })
        .expect(201)
    ).body.data;
    expect(batchItems.created).toBe(1);
    expect(batchItems.failed).toBe(1);
    const item = (
      await request(http)
        .get('/api/dicts/types/' + dictTypeId + '/items?keyword=imported')
        .set(adminHeaders)
    ).body.data.records[0];
    await request(http)
      .delete('/api/dicts/types/' + dictTypeId + '/items/' + item.id)
      .set(adminHeaders)
      .expect(200);

    const createdDictItem = await request(http)
      .post(`/api/dicts/types/${dictTypeId}/items`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        label: '官网直连',
        value: 'web',
        sortOrder: 10,
        color: 'success',
        enabled: true,
        description: '',
      })
      .expect(201);
    const dictItemId: string = createdDictItem.body.data.id;
    const reordered = await request(http)
      .patch(`/api/dicts/types/${dictTypeId}/items/${dictItemId}`)
      .set(adminHeaders)
      .send({ sortOrder: -20 })
      .expect(200);
    expect(reordered.body.data).toMatchObject({
      label: '官网直连',
      value: 'web',
      color: 'success',
      enabled: true,
      sortOrder: -20,
    });

    // AI modified: each concurrent editor must see their own response and audit snapshot.
    const patchItem = (body: object) =>
      request(http)
        .patch('/api/dicts/types/' + dictTypeId + '/items/' + dictItemId)
        .set(adminHeaders)
        .send(body);
    const edits = await Promise.all(
      [11, 22].map((sortOrder) => patchItem({ sortOrder }).expect(200)),
    );
    expect(edits.map((response) => response.body.data.sortOrder)).toEqual([
      11, 22,
    ]);
    expect(
      await database.query(
        "SELECT (detail->>'sortOrder')::int AS position FROM audit_logs WHERE action='admin.dict_item_updated' AND target_id=$1 ORDER BY position",
        [dictItemId],
      ),
    ).toEqual([{ position: -20 }, { position: 11 }, { position: 22 }]);
    for (const invalid of [
      { sortOrder: 10000 },
      { sortOrder: 'foo' },
      { sortOrder: 1.5 },
    ]) {
      const refusal = await patchItem(invalid).expect(400);
      expect(refusal.body).toMatchObject({
        code: 'VALIDATION_FAILED',
        fieldErrors: { sortOrder: '排序须为 -9999 到 9999 之间的整数' },
      });
    }
    const missingLabels = await patchItem({
      label: '',
      value: '',
      sortOrder: 5,
    }).expect(400);
    expect(missingLabels.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      message: '字典项参数校验未通过',
      fieldErrors: { label: expect.any(String), value: expect.any(String) },
    });

    // Duplicate value rejected with 409
    await request(http)
      .post(`/api/dicts/types/${dictTypeId}/items`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        label: '重复键值',
        value: 'web',
        sortOrder: 20,
        color: 'default',
        enabled: true,
        description: '',
      })
      .expect(409);

    // Deleting dict type while items exist returns 409 DICT_TYPE_IN_USE
    const dictDeleteBlocked = await request(http)
      .delete(`/api/dicts/types/${dictTypeId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(409);
    expect(dictDeleteBlocked.body.code).toBe('DICT_TYPE_IN_USE');

    // Delete item then delete type succeeds
    await request(http)
      .delete(`/api/dicts/types/${dictTypeId}/items/${dictItemId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

    await request(http)
      .delete(`/api/dicts/types/${dictTypeId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

    // 10b. Super admin can list all active sessions and force-kick member's session
    const sessionsRes = await request(http)
      .get('/api/sessions')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);
    const activeSessions = sessionsRes.body.data.records as Array<{
      id: string;
      userId: string;
      current: boolean;
    }>;
    const memberSession = activeSessions.find((s) => s.userId === memberId);
    expect(memberSession).toBeTruthy();
    expect(memberSession!.current).toBe(false);

    await request(http)
      .delete(`/api/sessions/${memberSession!.id}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

    const kickedMemberSession = await request(http)
      .get('/api/auth/session')
      .set('Cookie', memberCookie2)
      .expect(200);
    expect(kickedMemberSession.body.data).toBeNull();

    // 11. Super admin cannot delete self or disable the last active super admin
    await request(http)
      .delete(`/api/users/${adminUserId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(409);

    await request(http)
      .patch(`/api/users/${adminUserId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .send({
        displayName: '系统管理员',
        email: null,
        roleId: customRoleId,
        enabled: true,
      })
      .expect(409);

    await request(http)
      .post(`/api/users/${adminUserId}/reset-password`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(409);

    // 12. Super admin resets member password, deletes member, then deletes role
    const resetRes = await request(http)
      .post(`/api/users/${memberId}/reset-password`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);
    // AI modified: both core actions still use the shared delivery service when the inbox is enabled.
    const securityNotices = await database.query<{ title: string }[]>(
      "SELECT title FROM user_notifications WHERE user_id = $1 AND category = 'security'",
      [memberId],
    );
    expect(securityNotices.map((notice) => notice.title)).toEqual(
      expect.arrayContaining([
        '账号密码已被管理员重置',
        '设备会话已被管理员下线',
      ]),
    );
    const resetPassword: string = resetRes.body.data.temporaryPassword;
    await memberLogin('MemberPassword123').expect(401);
    await memberLogin(resetPassword)
      .expect(200)
      .expect(({ body }) => expect(body.data.mustChangePassword).toBe(true));
    await database.query(
      "UPDATE users SET temp_password_expires_at = now() - interval '1 second' WHERE id = $1",
      [memberId],
    );
    await memberLogin(resetPassword)
      .expect(401)
      .expect(({ body }) => expect(body.code).toBe('TEMP_PASSWORD_EXPIRED'));

    await request(http)
      .delete(`/api/users/${memberId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

    await request(http)
      .delete(`/api/roles/${customRoleId}`)
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

    // AI modified: check each audit action even when newer requests have filled the first page.
    for (const action of [
      'auth.login',
      'auth.password_changed',
      'admin.role_created',
      'admin.user_created',
      'admin.session_revoked',
      'admin.user_deleted',
      'admin.role_deleted',
      'admin.announcement_published',
      'admin.announcement_deleted',
      'admin.file_deleted',
      'admin.department_created',
      'admin.department_deleted',
      'settings.update',
    ]) {
      await request(http)
        .get('/api/audit-logs')
        .query({ action, pageSize: 1 })
        .set(adminHeaders)
        .expect(200)
        .expect(({ body }) =>
          expect(body.data.records[0]).toMatchObject({ action }),
        );
    }

    // 13. Logout invalidates session
    await request(http)
      .post('/api/auth/logout')
      .set('Host', '127.0.0.1:3000')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

    const afterLogout = await request(http)
      .get('/api/auth/session')
      .set('Cookie', rotatedCookie)
      .expect(200);
    expect(afterLogout.body.data).toBeNull();
  });
  it('enforces all five scopes on the four protected resources', async () => {
    const server = application!.getHttpServer(),
      superAdmin = application!.get(SuperAdminService);
    const origin = { Host: '127.0.0.1:3000', Origin: 'http://127.0.0.1:3000' };
    const init = await superAdmin.initializeSuperAdmin();
    const adminTemp = init.created
      ? init
      : await superAdmin.recoverSuperAdmin('admin');
    async function signIn(username: string, password: string) {
      const login = await request(server)
        .post('/api/auth/login')
        .set(origin)
        .send({ username, password, remember: false })
        .expect(200);
      const headers = {
        ...origin,
        Cookie: extractCookies(login.headers['set-cookie']),
        'X-Auth-Context': String(login.body.data.authContext),
      };
      const changed = await request(server)
        .post('/api/auth/change-password')
        .set(headers)
        .send({
          currentPassword: password,
          newPassword: 'ScopeTest9' + randomBytes(12).toString('hex'),
        })
        .expect(200);
      return {
        ...origin,
        Cookie: extractCookies(changed.headers['set-cookie']),
        'X-Auth-Context': String(changed.body.data.authContext),
      };
    }
    const admin = await signIn('admin', adminTemp.temporaryPassword!);
    const permissions = [
      'read:Department',
      'manage:Department',
      'read:AuditLog',
      'manage:File',
      'manage:Announcement',
    ];
    const role = (
      await request(server)
        .post('/api/roles')
        .set(admin)
        .send({ code: 'scope_tester', name: '范围测试', permissions })
        .expect(201)
    ).body.data;
    async function department(
      code: string,
      parentId: string | null = null,
    ): Promise<string> {
      return (
        await request(server)
          .post('/api/departments')
          .set(admin)
          .send({ code, name: code, parentId, sortOrder: 10, enabled: true })
          .expect(201)
      ).body.data.id;
    }
    const parent = await department('scope_parent'),
      child = await department('scope_child', parent),
      other = await department('scope_other');
    async function seed(username: string, departmentId: string) {
      const created = (
        await request(server)
          .post('/api/users')
          .set(admin)
          .send({
            username,
            displayName: username,
            roleId: role.id,
            departmentId,
            enabled: true,
          })
          .expect(201)
      ).body.data;
      const headers = await signIn(username, created.temporaryPassword);
      await request(server).get('/api/ai/runs').set(headers).expect(403);
      const file = (
        await request(server)
          .post('/api/files/upload')
          .set(headers)
          .attach('file', Buffer.from(username), {
            filename: username + '.txt',
            contentType: 'text/plain',
          })
          .expect(201)
      ).body.data;
      const post = (
        await request(server)
          .post('/api/admin/announcements')
          .set(headers)
          .send({
            title: username,
            content: username,
            category: 'announcement',
            targetScope: 'users',
            targetIds: [created.user.id],
          })
          .expect(201)
      ).body.data;
      return {
        headers,
        id: String(created.user.id),
        file: String(file.id),
        post: String(post.id),
      };
    }
    const member = await seed('scope.member', parent),
      peer = await seed('scope.peer', parent),
      sub = await seed('scope.child', child),
      outside = await seed('scope.other', other);
    const all = [member, peer, sub, outside];
    await request(server)
      .get('/api/notifications/stream')
      .query({ authContext: peer.headers['X-Auth-Context'] })
      .set('Cookie', member.headers.Cookie)
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('AUTH_CONTEXT_MISMATCH'));
    await request(server).get('/api/notifications/stream').expect(401);
    const configure = async (mode: string, ids: string[] = []) =>
      request(server)
        .patch('/api/roles/' + role.id)
        .set(admin)
        .send({
          name: '范围测试',
          permissions,
          dataScope: mode,
          customDeptIds: ids,
        })
        .expect(200);
    const get = async (path: string) =>
      (
        await request(server)
          .get('/api/' + path)
          .set(member.headers)
          .expect(200)
      ).body.data;
    interface Branch {
      id: string;
      children: Branch[];
    }
    const flatten = (nodes: Branch[]): string[] =>
      nodes.flatMap((n) => [n.id, ...flatten(n.children)]);
    for (const [mode, visible, depts] of [
      ['all', all, [parent, child, other]],
      ['dept_and_sub', [member, peer, sub], [parent, child]],
      ['dept', [member, peer], [parent]],
      ['self', [member], [parent]],
      ['custom', [member, outside], [other]],
    ] as const) {
      await configure(mode, mode === 'custom' ? [other] : []);
      const tree = flatten(await get('departments/tree'));
      for (const d of [parent, child, other])
        expect(tree.includes(d)).toBe((depts as readonly string[]).includes(d));
      // AI modified: a picker must not recover departments hidden by the operator's scope.
      const options = await get('departments/options?pageSize=100');
      const ids = options.records.map((row: { id: string }) => row.id);
      for (const id of [parent, child, other])
        expect(ids.includes(id)).toBe(tree.includes(id));
      const paths = [
        'files',
        'admin/announcements',
        'audit-logs?action=auth.login',
        'admin/announcements/recipients/users',
        'departments/all/users',
      ];
      const records = await Promise.all(
        paths.map((path) =>
          get(path + (path.includes('?') ? '&' : '?') + 'pageSize=100'),
        ),
      );
      const exported = await request(server)
        .get(
          '/api/audit-logs/export?action=auth.login&keyword=scope.&pageSize=1',
        )
        .set(member.headers)
        .expect(200)
        .expect('Content-Type', /text\/csv/)
        .expect('X-Export-Truncated', 'false');
      for (const account of all) {
        const allowed = visible.some((v) => v.id === account.id);
        expect(exported.text.includes(account.id)).toBe(allowed);
        for (const [idx, key, id] of [
          [0, 'id', account.file],
          [1, 'id', account.post],
          [2, 'actorUserId', account.id],
          [3, 'value', account.id],
          [4, 'id', account.id],
        ] as const)
          expect(
            records[idx].records.some(
              (row: Record<string, string>) => row[key] === id,
            ),
          ).toBe(allowed);
        if (!allowed)
          for (const path of [
            'files/' + account.file,
            'admin/announcements/' + account.post,
          ])
            await request(server)
              .delete('/api/' + path)
              .set(member.headers)
              .expect(403);
        await request(server)
          .get('/api/files/' + account.file + '/content')
          .set(member.headers)
          .expect(allowed ? 200 : 403);
      }
      expect((await get('auth/session')).user.dataScope).toBe(mode);
    }
    await configure('self');
    // AI modified: verify the export limit and spreadsheet escaping together against real stored records.
    await application!.get(DataSource).query(
      `INSERT INTO audit_logs (actor_user_id, actor_username, action, target_type, target_label, status)
        SELECT $1, 'scope.member', 'auth.login','csv_limit',' =1,"csv_limit"','success' FROM generate_series(1,5001)`,
      [member.id],
    );
    const capped = await request(server)
      .get('/api/audit-logs/export?keyword=csv_limit')
      .set(member.headers)
      .expect(200)
      .expect('X-Export-Truncated', 'true');
    expect(
      capped.text
        .replace(/^\uFEFF/, '')
        .trimEnd()
        .split('\r\n'),
    ).toHaveLength(5001);
    expect(capped.text).toContain(`"' =1,""csv_limit"""`);
    expect(
      (await get('audit-logs?action=audit.exported')).records[0].detail,
    ).toEqual({ records: 5000, truncated: true });
    await request(server)
      .post('/api/departments')
      .set(member.headers)
      .send({ name: 'restricted', code: 'restricted', parentId: parent })
      .expect(403);
    const retired = await department('scope_retired');
    await configure('custom', [retired]);
    await request(server)
      .delete('/api/departments/' + retired)
      .set(admin)
      .expect(200);
    expect((await get('auth/session')).user.dataScope).toBe('self');
    await configure('dept');
    await request(server)
      .post('/api/departments/members/transfer')
      .set(admin)
      .send({ userIds: [member.id], targetDepartmentId: null })
      .expect(201);
    expect((await get('auth/session')).user.dataScope).toBe('self');
    // AI modified: a live SSE response must never extend or outlive the actual browser session.
    const db = application!.get(DataSource);
    const context = member.headers['X-Auth-Context'];
    await db.query(
      "UPDATE sessions SET last_active_at=now()-interval '10 minutes' WHERE auth_context=$1",
      [context],
    );
    const sessionTimes = () =>
      db.query(
        'SELECT last_active_at, idle_expires_at FROM sessions WHERE auth_context=$1',
        [context],
      );
    const beforeStream = await sessionTimes();
    await application!.listen(0, '127.0.0.1');
    const eventUrl = new URL(
      '/api/notifications/stream',
      await application!.getUrl(),
    );
    eventUrl.searchParams.set('authContext', context);
    const connection = await fetch(eventUrl, {
      headers: { Cookie: member.headers.Cookie },
      signal: AbortSignal.timeout(8000),
    });
    expect(connection.status).toBe(200);
    expect(connection.headers.get('content-type')).toContain(
      'text/event-stream',
    );
    const frames = connection.body!.getReader();
    async function readFrame() {
      let block = '';
      const decoder = new TextDecoder();
      while (!block.includes('data:') || !block.endsWith('\n\n')) {
        const chunk = await frames.read();
        if (chunk.done)
          throw new Error(
            'Notification stream closed before sending the expected frame',
          );
        block += decoder.decode(chunk.value, { stream: true });
      }
      return block;
    }
    const publish = (title: string) =>
      request(server)
        .post('/api/admin/announcements')
        .set(admin)
        .send({
          title,
          content: title,
          targetScope: 'users',
          targetIds: [member.id],
        })
        .expect(201);
    try {
      expect(await readFrame()).toContain('event: unread_updated');
      await publish('SSE live delivery');
      expect(await readFrame()).toContain('SSE live delivery');
      await request(server)
        .get('/api/notifications')
        .set(member.headers)
        .expect(200);
      await request(server)
        .get('/api/notifications/unread-count')
        .set(member.headers)
        .expect(200);
      expect(await sessionTimes()).toEqual(beforeStream);
      await request(server)
        .post('/api/notifications/read-all')
        .set(member.headers)
        .expect(201);
      expect(await readFrame()).toContain('"unreadCount":0');
      expect(await sessionTimes()).not.toEqual(beforeStream);
      await db.query(
        'UPDATE sessions SET revoked_at=now() WHERE auth_context=$1',
        [context],
      );
      await publish('After session revocation');
      expect((await frames.read()).done).toBe(true);
    } finally {
      await frames.cancel();
    }
  }, 60000);
});

it('releases interrupted workers and settles a due slot across two enabled pollers', async () => {
  const db = application!.get(DataSource),
    worker = application!.get(JobsService);
  const job = (await worker.listJobs()).find(
    (j) => j.code === 'cleanup_completed_writes',
  )!;
  await db.query(
    "UPDATE scheduled_jobs SET timeout_ms=30000,enabled=true,cron_expression='0 3 * * *',next_run_at=now()-interval '1 minute' WHERE id=$1",
    [job.id],
  );
  const blocker = db.createQueryRunner();
  await blocker.connect();
  await blocker.startTransaction();
  try {
    await blocker.query('LOCK TABLE completed_writes IN ACCESS EXCLUSIVE MODE');
    // End only the fixture worker blocked on this table in the disposable database.
    const interrupted = worker.execute(job.id, null).then(
      () => false,
      () => true,
    );
    let pid: number | undefined;
    await vi.waitFor(
      async () => {
        const rows = await db.query<{ pid: number }[]>(
          "SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'WITH expired AS (%completed_writes%'",
        );
        pid = rows[0]?.pid;
        expect(pid).toBeDefined();
      },
      { timeout: 4000 },
    );
    await db.query('SELECT pg_terminate_backend($1)', [pid]);
    expect(await interrupted).toBe(true);
  } finally {
    await blocker.rollbackTransaction();
    await blocker.release();
  }
  const before = await db.query<{ count: number }[]>(
    "SELECT count(*)::int AS count FROM scheduled_job_runs WHERE job_id=$1 AND trigger_type='schedule'",
    [job.id],
  );
  const policy: HttpConfiguration = {
    ...configuration,
    scheduler: { enabled: true, pollIntervalMs: 5000 },
  };
  const replicas: NestExpressApplication<Server>[] = [];
  const loggers: LoggingRuntime[] = [];
  try {
    for (let i = 0; i < 2; i++) {
      const logger = new LoggingRuntime(policy);
      loggers.push(logger);
      await logger.ready();
      const graph = await Test.createTestingModule({
        imports: [AppModule.register(policy, logger)],
      }).compile();
      const replica =
        graph.createNestApplication<NestExpressApplication<Server>>();
      replicas.push(replica);
      await replica.init();
    }
    await vi.waitFor(
      async () => {
        const [latest] = await db.query<
          { last_status: string; next_run_at: Date }[]
        >('SELECT last_status,next_run_at FROM scheduled_jobs WHERE id=$1', [
          job.id,
        ]);
        expect(latest!.last_status).toBe('success');
        expect(latest!.next_run_at.getTime()).toBeGreaterThan(Date.now());
      },
      { timeout: 9000, interval: 100 },
    );
  } finally {
    await Promise.all(replicas.map((replica) => replica.close()));
    await Promise.all(loggers.map((logger) => logger.close()));
  }
  const [{ count }] = await db.query<[{ count: number }]>(
    "SELECT count(*)::int AS count FROM scheduled_job_runs WHERE job_id=$1 AND trigger_type='schedule'",
    [job.id],
  );
  expect(count).toBe(before[0]!.count + 1);
  const orphans = await db.query<{ status: string; error_message: string }[]>(
    "SELECT status,error_message FROM scheduled_job_runs WHERE job_id=$1 AND trigger_type='manual' ORDER BY started_at DESC LIMIT 1",
    [job.id],
  );
  expect(orphans[0]).toEqual({
    status: 'failure',
    error_message: 'INTERRUPTED',
  });
}, 20000);
it('removes only finished job runs older than the history retention period', async () => {
  const database = application!.get(DataSource);
  const jobs = application!.get(JobsService);
  const catalog = await jobs.listJobs();
  const history = catalog.find((job) => job.code === 'cleanup_job_runs')!;
  const source = catalog.find(
    (job) => job.code === 'cleanup_expired_sessions',
  )!;
  const expired = randomUUID(),
    recent = randomUUID(),
    active = randomUUID();
  await database.query(
    `INSERT INTO scheduled_job_runs
    (id,job_id,job_code,trigger_type,status,started_at,finished_at) VALUES
    ($1,$4,$5,'schedule','success',now()-interval '32 days',now()-interval '31 days'),
    ($2,$4,$5,'manual','failure',now()-interval '32 days',now()-interval '29 days'),
    ($3,$4,$5,'manual','running',now()-interval '32 days',NULL)`,
    [expired, recent, active, source.id, source.code],
  );
  const run = await jobs.execute(history.id, null);
  expect(run?.resultJson).toEqual({ removed: 1 });
  const remaining = await database.query<{ id: string }[]>(
    'SELECT id FROM scheduled_job_runs WHERE id=ANY($1::uuid[])',
    [[expired, recent, active]],
  );
  expect(remaining.map((row) => row.id).sort()).toEqual(
    [recent, active].sort(),
  );
});

// AI modified: a confirmed write may have succeeded just before the browser disconnected.
it('retains a write receipt until its interrupted AI task has settled', async () => {
  const db = application!.get(DataSource);
  const accountId = randomUUID(),
    operationId = randomUUID(),
    runId = randomUUID();
  await db.query(
    `WITH chat AS (
       INSERT INTO ai_conversations(account_id, title) VALUES ($1, '调动测试') RETURNING id
     ), task AS (
       INSERT INTO ai_runs(id, conversation_id, account_id, goal, mode, status)
       SELECT $2, id, $1, '调动成员', 'execute', 'waiting' FROM chat RETURNING id
     )
     INSERT INTO ai_run_steps(run_id, seq, call_id, tool_name, risk, arguments, operation_id, status, approved_at)
       SELECT id, 1, 'transfer', 'departments_transfer_members', 'write', '{}', $3, 'approved', now() FROM task`,
    [accountId, runId, operationId],
  );
  await db.query(
    `INSERT INTO completed_writes(account_id, operation, operation_id, fingerprint, created_at)
     VALUES ($1, 'transfer-members', $2, 'confirmed', now() - interval '8 days')`,
    [accountId, operationId],
  );
  const policy = {
    sessionsDays: 7,
    writesDays: 7,
    auditDays: 0,
    dryRun: false,
  };
  expect((await cleanExpiredRecords(db, policy)).completed_writes).toBe(0);
  await db.query(
    "UPDATE ai_runs SET status='cancelled', finished_at=now() WHERE id=$1",
    [runId],
  );
  expect((await cleanExpiredRecords(db, policy)).completed_writes).toBe(1);
  await db.query('DELETE FROM ai_conversations WHERE account_id=$1', [
    accountId,
  ]);
});

it('keeps recent receipts and audits and can preview and retry cleanup', async () => {
  const db = application!.get(DataSource);
  await application!.get(SuperAdminService).initializeSuperAdmin();
  // AI modified: expiration and revocation each end a session; recent and active sessions must survive cleanup.
  await db.query(`INSERT INTO sessions (user_id, token_hash, auth_context, idle_expires_at, absolute_expires_at, revoked_at, last_active_at)
    SELECT u.id, gen_random_uuid()::text, 'retention-fixture', now()+expired.idle, now()+expired.absolute, now()+expired.revoked, now()
    FROM (SELECT id FROM users LIMIT 1) u
    CROSS JOIN (VALUES
      (interval '-8 days', interval '2 days', NULL::interval),
      (interval '2 days', interval '-8 days', NULL::interval),
      (interval '2 days', interval '2 days', interval '-8 days'),
      (interval '2 days', interval '2 days', interval '-1 day'),
      (interval '2 days', interval '2 days', NULL::interval)
    ) AS expired(idle, absolute, revoked)`);
  const accountId = randomUUID();
  await db.query(
    `INSERT INTO completed_writes (account_id, operation, operation_id, fingerprint, resource_id, created_at)
      VALUES ($1, 'upload-file', $2, 'old', $3, now() - interval '8 days'),
             ($1, 'upload-file', $4, 'recent', $3, now())`,
    [accountId, randomUUID(), randomUUID(), randomUUID()],
  );
  await db.query(`INSERT INTO audit_logs (actor_username, action, target_type, created_at)
      VALUES ('maintenance-test', 'auth.login', 'user', now() - interval '8 days')`);
  const policy = { sessionsDays: 7, writesDays: 7, auditDays: 0, dryRun: true };
  expect(await cleanExpiredRecords(db, policy)).toMatchObject({
    sessions: 3,
    completed_writes: 1,
    audit_logs: 0,
  });
  expect(
    await cleanExpiredRecords(db, { ...policy, dryRun: false }),
  ).toMatchObject({ sessions: 3, completed_writes: 1, audit_logs: 0 });
  expect(
    await cleanExpiredRecords(db, { ...policy, dryRun: false }),
  ).toMatchObject({ sessions: 0, completed_writes: 0, audit_logs: 0 });
  expect(
    await db.query(
      "SELECT count(*)::int AS remaining FROM sessions WHERE auth_context='retention-fixture'",
    ),
  ).toEqual([{ remaining: 2 }]);
  expect(
    await db.query(
      'SELECT fingerprint FROM completed_writes WHERE account_id=$1',
      [accountId],
    ),
  ).toEqual([{ fingerprint: 'recent' }]);
  expect(
    await cleanExpiredRecords(db, { ...policy, auditDays: 7 }),
  ).toMatchObject({ audit_logs: 1 });
  expect(
    await cleanExpiredRecords(db, { ...policy, auditDays: 7, dryRun: false }),
  ).toMatchObject({ audit_logs: 1 });
});

function otp(counter: number) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', '12345678901234567890')
    .update(buffer)
    .digest();
  return ((mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff) % 1_000_000)
    .toString()
    .padStart(6, '0');
}

// AI modified: exercise both serialized credential consumption and session invalidation over HTTP.
it('binds an authenticator, refuses replay and consumes a recovery code only once', async () => {
  const server = application!.getHttpServer();
  const superAdmin = application!.get(SuperAdminService);
  const origin = { Host: '127.0.0.1:3000', Origin: 'http://127.0.0.1:3000' };
  const initial = await superAdmin.initializeSuperAdmin();
  const bootstrap = initial.created
    ? initial
    : await superAdmin.recoverSuperAdmin('admin');
  const post = (path: string) =>
    request(server)
      .post('/api/auth/' + path)
      .set(origin);
  const signIn = (password: string, otpCode?: string) =>
    post('login').send({
      username: 'admin',
      password,
      remember: false,
      otpCode,
    });
  const sessionHeaders = (response: request.Response) => ({
    Cookie: extractCookies(response.headers['set-cookie']),
    'X-Auth-Context': String(response.body.data.authContext),
  });
  const first = await signIn(bootstrap.temporaryPassword!).expect(200);
  const password = 'FactorPassword8' + randomUUID();
  const active = sessionHeaders(
    await post('change-password')
      .set(sessionHeaders(first))
      .send({
        currentPassword: bootstrap.temporaryPassword,
        newPassword: password,
      })
      .expect(200),
  );
  const other = sessionHeaders(await signIn(password).expect(200));
  // AI modified: malformed forms never count against the login limit or revoke another session.
  const db = application!.get(DataSource);
  for (const invalid of [{}, { password: 123 }, { password: '' }]) {
    const rejected = await post('recovery-code')
      .set(active)
      .send(invalid)
      .expect(400);
    expect(rejected.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      fieldErrors: { password: expect.any(String) },
    });
  }
  const incomplete = await post('authenticator')
    .set(active)
    .send({ action: 'enable' })
    .expect(400);
  expect(incomplete.body.fieldErrors).toMatchObject({
    password: expect.any(String),
    otpCode: expect.any(String),
    secret: expect.any(String),
  });
  expect(
    await db.query(
      "SELECT id FROM audit_logs WHERE action='auth.security_verification'",
    ),
  ).toEqual([]);
  const express = application!.getHttpAdapter().getInstance();
  const trustProxy = express.get('trust proxy');
  application!.set('trust proxy', 1);
  try {
    await post('recovery-code')
      .set(active)
      .set('User-Agent', 'review-mobile')
      .set('X-Forwarded-For', '192.0.2.50')
      .send({ password: 'invalid' })
      .expect(400);
    expect(
      await db.query(
        "SELECT ip_address,user_agent FROM audit_logs WHERE action='auth.security_verification'",
      ),
    ).toEqual([{ ip_address: '192.0.2.50', user_agent: 'review-mobile' }]);
  } finally {
    application!.set('trust proxy', trustProxy);
  }
  const issue = await post('recovery-code')
    .set(active)
    .send({ password, otpCode: '' })
    .expect(200);
  const retired = String(issue.body.data.recoveryCode);
  expect(
    (await request(server).get('/api/auth/session').set(other)).body.data,
  ).toBeNull();
  const seed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  const counter = Math.floor(Date.now() / 30_000);
  const enrollment = await post('authenticator')
    .set(active)
    .send({
      action: 'enable',
      secret: seed,
      password,
      otpCode: otp(counter),
    })
    .expect(200);
  const code = String(enrollment.body.data.recoveryCode);
  expect(code).toHaveLength(48);
  expect(
    (await request(server).get('/api/auth/factors').set(active).expect(200))
      .body.data,
  ).toEqual({ enabled: true, hasRecoveryCode: true, canEnroll: true });
  await signIn(password)
    .expect(401)
    .expect((response) => expect(response.body.code).toBe('TOTP_REQUIRED'));
  await signIn(password, otp(counter)).expect(400);
  const concurrentLogins = await Promise.all([
    signIn(password, otp(counter + 1)),
    signIn(password, otp(counter + 1)),
  ]);
  expect(
    concurrentLogins
      .map((res) => res.status)
      .sort((first, second) => first - second),
  ).toEqual([200, 400]);
  const successful = sessionHeaders(
    concurrentLogins.find((res) => res.status === 200)!,
  );
  // Recovery must also release an account locked by repeated invalid second factors.
  let refused = await signIn(password, 'invalid');
  for (let attempt = 0; attempt < 20 && refused.status !== 429; attempt++) {
    refused = await signIn(password, 'invalid');
  }
  expect(refused.status).toBe(429);
  const newPassword = 'RecoveredAccount8' + randomUUID();
  const recover = (recoveryCode: string) =>
    post('recover').send({ username: 'admin', recoveryCode, newPassword });
  await recover(retired).expect(400);
  // AI modified: commit recovery while an authenticated profile request is waiting to write.
  const users = db.getRepository(db.getMetadata('users').target);
  const update = users.update.bind(users);
  const recoveryStatuses: number[] = [];
  const profileWrite = vi
    .spyOn(users, 'update')
    .mockImplementationOnce(async (criteria, fields) => {
      const responses = await Promise.all([recover(code), recover(code)]);
      recoveryStatuses.push(...responses.map((response) => response.status));
      return update(criteria, fields);
    });
  try {
    await request(server)
      .patch('/api/auth/profile')
      .set(origin)
      .set(active)
      .send({ displayName: 'Updated while recovering', email: null })
      .expect(200);
    expect(profileWrite).toHaveBeenCalledWith(expect.any(String), {
      displayName: 'Updated while recovering',
      email: null,
    });
  } finally {
    profileWrite.mockRestore();
  }
  expect(recoveryStatuses.sort((first, second) => first - second)).toEqual([
    200, 400,
  ]);
  for (const headers of [active, successful])
    expect(
      (await request(server).get('/api/auth/session').set(headers)).body.data,
    ).toBeNull();
  await signIn(password).expect(401);
  await signIn(newPassword).expect(200);
});

// AI modified: a temporary password must preserve an enrolled member's second-factor recovery route.
it.each([false, true])(
  'resets a member password with authenticator enrollment %s',
  async (enrolled) => {
    const server = application!.getHttpServer();
    const users = application!.get(UsersAdminService);
    const role = await application!.get(RolesAdminService).createRole({
      code: 'reset_' + enrolled,
      name: 'Reset ' + enrolled,
      description: '',
      permissions: [],
    });
    const username = 'reset.' + enrolled;
    const member = await users.createAdminUser({
      username,
      displayName: username,
      email: null,
      enabled: true,
      roleId: role.id,
    });
    const origin = { Host: '127.0.0.1:3000', Origin: 'http://127.0.0.1:3000' };
    const post = (path: string) =>
      request(server)
        .post('/api/auth/' + path)
        .set(origin);
    const login = (password: string) =>
      post('login').send({ username, password, remember: false });
    const headers = (response: request.Response) => ({
      Cookie: extractCookies(response.headers['set-cookie']),
      'X-Auth-Context': String(response.body.data.authContext),
    });
    const initial = await login(member.temporaryPassword).expect(200);
    const password = 'ResetMember8' + randomUUID();
    const active = headers(
      await post('change-password')
        .set(headers(initial))
        .send({
          currentPassword: member.temporaryPassword,
          newPassword: password,
        })
        .expect(200),
    );
    const credential = enrolled
      ? await post('authenticator')
          .set(active)
          .send({
            action: 'enable',
            secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
            password,
            otpCode: otp(Math.floor(Date.now() / 30_000)),
          })
          .expect(200)
      : await post('recovery-code').set(active).send({ password }).expect(200);
    const reset = await users.resetUserPassword(member.user.id);
    expect(
      (await request(server).get('/api/auth/session').set(active)).body.data,
    ).toBeNull();
    const newPassword = 'SavedCredential8' + randomUUID();
    const recover = () =>
      post('recover').send({
        username,
        newPassword,
        recoveryCode: credential.body.data.recoveryCode,
      });
    if (enrolled) {
      await login(reset.temporaryPassword)
        .expect(401)
        .expect(({ body }) => expect(body.code).toBe('TOTP_REQUIRED'));
      await recover().expect(200);
      await login(newPassword).expect(200);
    } else {
      await login(reset.temporaryPassword)
        .expect(200)
        .expect(({ body }) => expect(body.data.mustChangePassword).toBe(true));
    }
    await recover()
      .expect(400)
      .expect(({ body }) => expect(body.code).toBe('INVALID_RECOVERY_CODE'));
  },
);
