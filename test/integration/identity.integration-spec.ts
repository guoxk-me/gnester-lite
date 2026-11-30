import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:net';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module.js';
import { configureDatabase } from '../../src/database/database.config.js';
import { InitIdentitySchema1764250000000 } from '../../src/database/migrations/1764250000000-InitIdentitySchema.js';
import { CreateAuditLogsTable1764300000000 } from '../../src/database/migrations/1764300000000-CreateAuditLogsTable.js';
import { LoggingRuntime } from '../../src/logging/logging.js';
import { registerRequestLogging } from '../../src/logging/request-logging.middleware.js';
import { IdentityService } from '../../src/modules/identity/identity.service.js';
import { testConfiguration } from '../fixtures/configuration.js';

const testDatabaseName = `gnester_lite_identity_${randomBytes(6).toString('hex')}`;
const configuration = testConfiguration(testDatabaseName);
const logging = new LoggingRuntime(configuration);

let maintenanceConnection: DataSource;
let migrationConnection: DataSource;
let application: INestApplication<Server> | undefined;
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
