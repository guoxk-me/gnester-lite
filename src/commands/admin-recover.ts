import { runAdminCommand } from './admin-command.js';

const username = process.argv[2]?.trim();
if (!username) {
  process.stderr.write(
    'admin:recover failed: Usage: pnpm admin:recover <super-admin-username>\n',
  );
  process.exitCode = 1;
} else {
  await runAdminCommand('admin:recover', async (admin) => {
    const account = await admin.recoverSuperAdmin(username);
    process.stdout.write(
      `Super admin "${username}" recovered and all old sessions revoked.\nTemporary Password (shown once): ${account.temporaryPassword}\nExpires At: ${account.tempPasswordExpiresAt}\n`,
    );
  });
}
