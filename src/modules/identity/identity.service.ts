import { Inject, Injectable } from '@nestjs/common';
import { AuthSessionService } from './auth-session.service.js';
import { UsersAdminService } from './users-admin.service.js';
import { RolesAdminService } from './roles-admin.service.js';
import { DepartmentsAdminService } from './departments-admin.service.js';
import { DictsAdminService } from './dicts-admin.service.js';
import { NotificationsAdminService } from './notifications-admin.service.js';
import { FilesAdminService } from './files-admin.service.js';
import { GovernanceService } from './governance.service.js';

// AI modified: keep the exported service API stable while controllers depend on their own domain.
@Injectable()
export class IdentityService {
  constructor(
    @Inject(GovernanceService) private readonly governance: GovernanceService,
    @Inject(AuthSessionService) private readonly auth: AuthSessionService,
    @Inject(DictsAdminService) private readonly dictionaries: DictsAdminService,
    @Inject(UsersAdminService) private readonly usersAdmin: UsersAdminService,
    @Inject(RolesAdminService) private readonly roles: RolesAdminService,
    @Inject(NotificationsAdminService)
    private readonly inbox: NotificationsAdminService,
    @Inject(FilesAdminService) private readonly fileAdmin: FilesAdminService,
    @Inject(DepartmentsAdminService)
    private readonly departmentsAdmin: DepartmentsAdminService,
  ) {}

  dashboardOverview(
    ...args: Parameters<GovernanceService['dashboardOverview']>
  ) {
    return this.governance.dashboardOverview(...args);
  }

  publicSite(...args: Parameters<GovernanceService['publicSite']>) {
    return this.governance.publicSite(...args);
  }

  systemSettings(...args: Parameters<GovernanceService['systemSettings']>) {
    return this.governance.systemSettings(...args);
  }

  saveSettings(...args: Parameters<GovernanceService['saveSettings']>) {
    return this.governance.saveSettings(...args);
  }

  hasWriteReceipt(...args: Parameters<AuthSessionService['hasWriteReceipt']>) {
    return this.auth.hasWriteReceipt(...args);
  }

  loginSecurityOverview(
    ...args: Parameters<GovernanceService['loginSecurityOverview']>
  ) {
    return this.governance.loginSecurityOverview(...args);
  }

  unlockLoginAccount(
    ...args: Parameters<GovernanceService['unlockLoginAccount']>
  ) {
    return this.governance.unlockLoginAccount(...args);
  }

  listAuditLogs(...args: Parameters<GovernanceService['listAuditLogs']>) {
    return this.governance.listAuditLogs(...args);
  }

  listDictOptionsByCode(
    ...args: Parameters<DictsAdminService['listDictOptionsByCode']>
  ) {
    return this.dictionaries.listDictOptionsByCode(...args);
  }

  listDictTypes(...args: Parameters<DictsAdminService['listDictTypes']>) {
    return this.dictionaries.listDictTypes(...args);
  }

  createDictType(...args: Parameters<DictsAdminService['createDictType']>) {
    return this.dictionaries.createDictType(...args);
  }

  updateDictType(...args: Parameters<DictsAdminService['updateDictType']>) {
    return this.dictionaries.updateDictType(...args);
  }

  deleteDictType(...args: Parameters<DictsAdminService['deleteDictType']>) {
    return this.dictionaries.deleteDictType(...args);
  }

  listDictItems(...args: Parameters<DictsAdminService['listDictItems']>) {
    return this.dictionaries.listDictItems(...args);
  }

  createDictItem(...args: Parameters<DictsAdminService['createDictItem']>) {
    return this.dictionaries.createDictItem(...args);
  }

  updateDictItem(...args: Parameters<DictsAdminService['updateDictItem']>) {
    return this.dictionaries.updateDictItem(...args);
  }

  deleteDictItem(...args: Parameters<DictsAdminService['deleteDictItem']>) {
    return this.dictionaries.deleteDictItem(...args);
  }

  toSessionPayload(
    ...args: Parameters<AuthSessionService['toSessionPayload']>
  ) {
    return this.auth.toSessionPayload(...args);
  }

  buildSessionPayload(
    ...args: Parameters<AuthSessionService['buildSessionPayload']>
  ) {
    return this.auth.buildSessionPayload(...args);
  }

  resolvePrincipal(
    ...args: Parameters<AuthSessionService['resolvePrincipal']>
  ) {
    return this.auth.resolvePrincipal(...args);
  }

  createAbilityForPrincipal(
    ...args: Parameters<AuthSessionService['createAbilityForPrincipal']>
  ) {
    return this.auth.createAbilityForPrincipal(...args);
  }

  hasPermission(...args: Parameters<AuthSessionService['hasPermission']>) {
    return this.auth.hasPermission(...args);
  }

  login(...args: Parameters<AuthSessionService['login']>) {
    return this.auth.login(...args);
  }

  logoutCurrent(...args: Parameters<AuthSessionService['logoutCurrent']>) {
    return this.auth.logoutCurrent(...args);
  }

  changeOwnPassword(
    ...args: Parameters<AuthSessionService['changeOwnPassword']>
  ) {
    return this.auth.changeOwnPassword(...args);
  }

  updateOwnProfile(
    ...args: Parameters<AuthSessionService['updateOwnProfile']>
  ) {
    return this.auth.updateOwnProfile(...args);
  }

  listOwnActivity(...args: Parameters<AuthSessionService['listOwnActivity']>) {
    return this.auth.listOwnActivity(...args);
  }

  listOwnSessions(...args: Parameters<AuthSessionService['listOwnSessions']>) {
    return this.auth.listOwnSessions(...args);
  }

  revokeOwnSession(
    ...args: Parameters<AuthSessionService['revokeOwnSession']>
  ) {
    return this.auth.revokeOwnSession(...args);
  }

  revokeOtherOwnSessions(
    ...args: Parameters<AuthSessionService['revokeOtherOwnSessions']>
  ) {
    return this.auth.revokeOtherOwnSessions(...args);
  }

  revokeAllOwnSessions(
    ...args: Parameters<AuthSessionService['revokeAllOwnSessions']>
  ) {
    return this.auth.revokeAllOwnSessions(...args);
  }

  listAdminSessions(
    ...args: Parameters<UsersAdminService['listAdminSessions']>
  ) {
    return this.usersAdmin.listAdminSessions(...args);
  }

  revokeAdminSession(
    ...args: Parameters<UsersAdminService['revokeAdminSession']>
  ) {
    return this.usersAdmin.revokeAdminSession(...args);
  }

  getPermissionCatalog(
    ...args: Parameters<RolesAdminService['getPermissionCatalog']>
  ) {
    return this.roles.getPermissionCatalog(...args);
  }

  listRoles(...args: Parameters<RolesAdminService['listRoles']>) {
    return this.roles.listRoles(...args);
  }

  getRole(...args: Parameters<RolesAdminService['getRole']>) {
    return this.roles.getRole(...args);
  }

  createRole(...args: Parameters<RolesAdminService['createRole']>) {
    return this.roles.createRole(...args);
  }

  updateRole(...args: Parameters<RolesAdminService['updateRole']>) {
    return this.roles.updateRole(...args);
  }

  deleteRole(...args: Parameters<RolesAdminService['deleteRole']>) {
    return this.roles.deleteRole(...args);
  }

  listUsers(...args: Parameters<UsersAdminService['listUsers']>) {
    return this.usersAdmin.listUsers(...args);
  }

  getUser(...args: Parameters<UsersAdminService['getUser']>) {
    return this.usersAdmin.getUser(...args);
  }

  importUsers(...args: Parameters<UsersAdminService['importUsers']>) {
    return this.usersAdmin.importUsers(...args);
  }

  importDictItems(...args: Parameters<DictsAdminService['importDictItems']>) {
    return this.dictionaries.importDictItems(...args);
  }

  createAdminUser(...args: Parameters<UsersAdminService['createAdminUser']>) {
    return this.usersAdmin.createAdminUser(...args);
  }

  updateAdminUser(...args: Parameters<UsersAdminService['updateAdminUser']>) {
    return this.usersAdmin.updateAdminUser(...args);
  }

  resetUserPassword(
    ...args: Parameters<UsersAdminService['resetUserPassword']>
  ) {
    return this.usersAdmin.resetUserPassword(...args);
  }

  deleteAdminUser(...args: Parameters<UsersAdminService['deleteAdminUser']>) {
    return this.usersAdmin.deleteAdminUser(...args);
  }

  getUnreadNotificationCount(
    ...args: Parameters<NotificationsAdminService['getUnreadNotificationCount']>
  ) {
    return this.inbox.getUnreadNotificationCount(...args);
  }

  listUserNotifications(
    ...args: Parameters<NotificationsAdminService['listUserNotifications']>
  ) {
    return this.inbox.listUserNotifications(...args);
  }

  markNotificationAsRead(
    ...args: Parameters<NotificationsAdminService['markNotificationAsRead']>
  ) {
    return this.inbox.markNotificationAsRead(...args);
  }

  markAllNotificationsAsRead(
    ...args: Parameters<NotificationsAdminService['markAllNotificationsAsRead']>
  ) {
    return this.inbox.markAllNotificationsAsRead(...args);
  }

  deleteUserNotification(
    ...args: Parameters<NotificationsAdminService['deleteUserNotification']>
  ) {
    return this.inbox.deleteUserNotification(...args);
  }

  listAnnouncementRecipients(
    ...args: Parameters<NotificationsAdminService['listAnnouncementRecipients']>
  ) {
    return this.inbox.listAnnouncementRecipients(...args);
  }

  listAnnouncements(
    ...args: Parameters<NotificationsAdminService['listAnnouncements']>
  ) {
    return this.inbox.listAnnouncements(...args);
  }

  publishAnnouncement(
    ...args: Parameters<NotificationsAdminService['publishAnnouncement']>
  ) {
    return this.inbox.publishAnnouncement(...args);
  }

  deleteAnnouncement(
    ...args: Parameters<NotificationsAdminService['deleteAnnouncement']>
  ) {
    return this.inbox.deleteAnnouncement(...args);
  }

  uploadFile(...args: Parameters<FilesAdminService['uploadFile']>) {
    return this.fileAdmin.uploadFile(...args);
  }

  listStoredFiles(...args: Parameters<FilesAdminService['listStoredFiles']>) {
    return this.fileAdmin.listStoredFiles(...args);
  }

  getStoredFileContent(
    ...args: Parameters<FilesAdminService['getStoredFileContent']>
  ) {
    return this.fileAdmin.getStoredFileContent(...args);
  }

  deleteStoredFile(...args: Parameters<FilesAdminService['deleteStoredFile']>) {
    return this.fileAdmin.deleteStoredFile(...args);
  }

  listDepartmentTree(
    ...args: Parameters<DepartmentsAdminService['listDepartmentTree']>
  ) {
    return this.departmentsAdmin.listDepartmentTree(...args);
  }

  createDepartment(
    ...args: Parameters<DepartmentsAdminService['createDepartment']>
  ) {
    return this.departmentsAdmin.createDepartment(...args);
  }

  updateDepartment(
    ...args: Parameters<DepartmentsAdminService['updateDepartment']>
  ) {
    return this.departmentsAdmin.updateDepartment(...args);
  }

  transferDepartmentMembers(
    ...args: Parameters<DepartmentsAdminService['transferDepartmentMembers']>
  ) {
    return this.departmentsAdmin.transferDepartmentMembers(...args);
  }

  reorderDepartment(
    ...args: Parameters<DepartmentsAdminService['reorderDepartment']>
  ) {
    return this.departmentsAdmin.reorderDepartment(...args);
  }

  deleteDepartment(
    ...args: Parameters<DepartmentsAdminService['deleteDepartment']>
  ) {
    return this.departmentsAdmin.deleteDepartment(...args);
  }

  initializeSuperAdmin(
    ...args: Parameters<UsersAdminService['initializeSuperAdmin']>
  ) {
    return this.usersAdmin.initializeSuperAdmin(...args);
  }

  recoverSuperAdmin(
    ...args: Parameters<UsersAdminService['recoverSuperAdmin']>
  ) {
    return this.usersAdmin.recoverSuperAdmin(...args);
  }
}
