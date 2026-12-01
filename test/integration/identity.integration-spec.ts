import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { registerImportBodyLimit } from '../../src/common/import-body-limit.js';
import { AppModule } from '../../src/app.module.js';
import { configureDatabase } from '../../src/database/database.config.js';
import { InitIdentitySchema1764250000000 } from '../../src/database/migrations/1764250000000-InitIdentitySchema.js';
import { CreateAuditLogsTable1764300000000 } from '../../src/database/migrations/1764300000000-CreateAuditLogsTable.js';
import { CreateDictsTables1764350000000 } from '../../src/database/migrations/1764350000000-CreateDictsTables.js';
import { CreateNotificationsTables1764400000000 } from '../../src/database/migrations/1764400000000-CreateNotificationsTables.js';
import { CreateStoredFilesTable1764450000000 } from '../../src/database/migrations/1764450000000-CreateStoredFilesTable.js';
import { CreateDepartmentsAndUserDept1764500000000 } from '../../src/database/migrations/1764500000000-CreateDepartmentsAndUserDept.js';
import { AddUserAvatarUrl1764550000000 } from '../../src/database/migrations/1764550000000-AddUserAvatarUrl.js';
import { AddDepartmentLeaderUserId1764600000000 } from '../../src/database/migrations/1764600000000-AddDepartmentLeaderUserId.js';
import { CreateCompletedWrites1764650000000 } from '../../src/database/migrations/1764650000000-CreateCompletedWrites.js';
import { CreateSystemSettingsTable1764700000000 } from '../../src/database/migrations/1764700000000-CreateSystemSettingsTable.js';
import { LoggingRuntime } from '../../src/logging/logging.js';
import { registerRequestLogging } from '../../src/logging/request-logging.middleware.js';
import { IdentityService } from '../../src/modules/identity/identity.service.js';
import { testConfiguration } from '../fixtures/configuration.js';

const testDatabaseName = `gnester_lite_identity_${randomBytes(6).toString('hex')}`;
const configuration = testConfiguration(testDatabaseName);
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
    ],
  });
  await migrationConnection.initialize();
  await migrationConnection.runMigrations();
  await migrationConnection.destroy();

  await logging.ready();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.register(configuration, logging)],
  }).compile();
  application = moduleRef.createNestApplication();
  registerRequestLogging(application);
  registerImportBodyLimit(application);
  await application.init();
}, 60_000);

afterAll(async () => {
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

describe('Identity real-PostgreSQL integration', () => {
  it('enforces admin bootstrap, forced password change, CSRF/auth-context guards, and RBAC invariants', async () => {
    const http = application!.getHttpServer();
    const identity = application!.get(IdentityService);

    // 1. Seed initial super_admin
    const bootstrap = await identity.initializeSuperAdmin();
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
    const bundle = (
      await request(http).get('/api/settings').set(adminHeaders).expect(200)
    ).body.data;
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
    await request(http)
      .put('/api/settings')
      .set(adminHeaders)
      .send({
        ...bundle.settings,
        site: { ...bundle.settings.site, siteName: 'Operations' },
      })
      .expect(200);
    const publicSite = (
      await request(http).get('/api/settings/public').expect(200)
    ).body.data;
    expect(publicSite.siteName).toBe('Operations');
    expect(publicSite.security).toBeUndefined();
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
    const assignMemberRes = await request(http)
      .post('/api/departments/members/transfer')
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

    // Unauthenticated file content request must still be rejected with 401
    await request(http).get(`/api/files/${uploadedFileId}/content`).expect(401);

    // Authenticated browser <img>/<a> request (session cookie only, no X-Auth-Context header)
    const downloadedRes = await request(http)
      .get(`/api/files/${uploadedFileId}/content?download=1`)
      .set('Cookie', memberCookie2)
      .expect(200);
    expect(downloadedRes.headers['x-content-type-options']).toBe('nosniff');
    expect(downloadedRes.text).toBe('hello storage world');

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

    await request(http)
      .delete(`/api/files/${avatar.body.data.id}`)
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);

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
    expect(resetRes.body.data.temporaryPassword).toBeTruthy();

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

    // 12b. Audit logs recorded all key security & admin actions
    const auditRes = await request(http)
      .get('/api/audit-logs?page=1&pageSize=50')
      .set('Cookie', rotatedCookie)
      .set('X-Auth-Context', rotatedAuthContext)
      .expect(200);
    const auditActions = (
      auditRes.body.data.records as Array<{ action: string }>
    ).map((entry) => entry.action);
    expect(auditActions).toContain('auth.login');
    expect(auditActions).toContain('auth.password_changed');
    expect(auditActions).toContain('admin.role_created');
    expect(auditActions).toContain('admin.user_created');
    expect(auditActions).toContain('admin.session_revoked');
    expect(auditActions).toContain('admin.user_deleted');
    expect(auditActions).toContain('admin.role_deleted');
    expect(auditActions).toContain('admin.announcement_published');
    expect(auditActions).toContain('admin.announcement_deleted');
    expect(auditActions).toContain('admin.file_deleted');
    expect(auditActions).toContain('admin.department_created');
    expect(auditActions).toContain('admin.department_deleted');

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
});
