import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, cp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';

const root = fileURLToPath(new URL('../', import.meta.url));
await mkdir(resolve(root, '.test-dist'), { recursive: true });
// AI modified: each invocation owns its compiler output, migrations and runtime bundle.
const output = await mkdtemp(resolve(root, '.test-dist/run-'));
const productionDirectory = await mkdtemp(
  join(tmpdir(), 'gnester-production-'),
);
function run(args, env = process.env, cwd = root, command = process.execPath) {
  return new Promise((accept, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) =>
      code === 0
        ? accept()
        : reject(new Error(`Integration command failed (${code ?? signal})`)),
    );
  });
}
try {
  await run([
    'node_modules/typescript/bin/tsc',
    '-p',
    'tsconfig.integration.json',
    '--outDir',
    output,
    '--incremental',
    'false',
  ]);
  await cp(resolve(root, 'config'), resolve(output, 'config'), {
    recursive: true,
  });
  await run([
    'node_modules/typescript/bin/tsc',
    '-p',
    'tsconfig.build.json',
    '--outDir',
    resolve(output, 'runtime/dist'),
    '--incremental',
    'false',
  ]);
  await cp(resolve(root, 'config'), resolve(output, 'runtime/config'), {
    recursive: true,
  });
  // AI modified: production startup runs outside the checkout with only production dependencies.
  await cp(resolve(output, 'runtime'), productionDirectory, {
    recursive: true,
  });
  for (const filename of [
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
  ]) {
    await cp(resolve(root, filename), resolve(productionDirectory, filename));
  }
  await run(
    ['install', '--prod', '--offline', '--ignore-scripts', '--frozen-lockfile'],
    process.env,
    productionDirectory,
    'pnpm',
  );
  await run(
    [
      'node_modules/vitest/vitest.mjs',
      'run',
      '--config',
      'vitest.config.integration.ts',
    ],
    {
      ...process.env,
      GNESTER_TEST_OUTPUT: output,
      GNESTER_PRODUCTION_BUNDLE: productionDirectory,
    },
  );
} finally {
  await rm(output, { recursive: true, force: true });
  await rm(productionDirectory, { recursive: true, force: true });
}
