import { runAdminCommand } from './admin-command.js';

const username = process.argv[2]?.trim() || 'admin';
const displayName = process.argv[3]?.trim() || '超级管理员';

await runAdminCommand('admin:init', async (admin) => {
  const account = await admin.initializeSuperAdmin(username, displayName);
  if (!account.created) {
    process.stdout.write(
      `Super admin already initialized. Skipped creating "${account.username}".\n`,
    );
  } else {
    process.stdout.write(
      `Super admin initialized.\nUsername: ${account.username}\nTemporary Password (shown once): ${account.temporaryPassword}\n`,
    );
  }
});
