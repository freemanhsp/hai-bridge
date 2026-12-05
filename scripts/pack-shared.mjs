import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildRelease } from './pack.mjs';

const execute = promisify(execFile), sourceRoot = fileURLToPath(new URL('../', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export async function buildSharedDelivery({ root = sourceRoot, outputRoot = path.join(root, '.local', 'artifacts'), npmCli = process.env.npm_execpath } = {}) {
  const release = await buildRelease({ root, outputRoot, npmCli });
  if (!['0.6.0', '0.6.1', '0.6.2'].includes(release.version)) throw new Error('Shared delivery requires a tested 0.6.0, 0.6.1 or 0.6.2 runtime');
  const bundle = path.join(release.directory, 'shared-delivery'); await fs.mkdir(bundle, { mode: 0o700 });
  const files = [];
  for (const [name, source] of [[release.filename, release.archive], ['shared-checks.mjs', path.join(root, 'scripts', 'shared-checks.mjs')],
    ['windows-shared-upgrade.ps1', path.join(root, 'scripts', 'windows-shared-upgrade.ps1')], ['README.md', path.join(root, 'docs', 'shared-upgrade.md')]]) {
    const info = await fs.lstat(source); if (!info.isFile() || info.isSymbolicLink()) throw new Error('Regular public delivery files required');
    const bytes = await fs.readFile(source); await fs.writeFile(path.join(bundle, name), bytes, { flag: 'wx', mode: 0o600 });
    files.push({ name, sha256: sha(bytes) });
  }
  const manifest = { schema_version: 1, version: release.version, scope: 'public-runtime-and-checks-no-credentials',
    runtime: { filename: release.filename, sha256: release.sha256 }, files };
  await fs.writeFile(path.join(bundle, 'delivery.json'), JSON.stringify(manifest, null, 2) + String.fromCharCode(10), { flag: 'wx', mode: 0o600 });
  const filename = 'hai-bridge-' + release.version + '-shared-delivery.tgz', archive = path.join(release.directory, filename);
  await execute('tar', ['-czf', archive, '-C', release.directory, 'shared-delivery'], { timeout: 30000 }); await fs.chmod(archive, 0o600);
  const result = { ...release, runtime_archive: release.archive, runtime_sha256: release.sha256, archive, filename, sha256: sha(await fs.readFile(archive)),
    delivery_files: ['delivery.json', ...files.map(file => file.name)] };
  await fs.writeFile(path.join(release.directory, 'SHARED-SHA256SUMS'), result.sha256 + '  ' + filename + String.fromCharCode(10), { flag: 'wx', mode: 0o600 });
  await fs.writeFile(path.join(release.directory, 'delivery-release.json'), JSON.stringify(result, null, 2) + String.fromCharCode(10), { flag: 'wx', mode: 0o600 });
  return result;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildSharedDelivery().then(result => console.log(JSON.stringify(result, null, 2))).catch(() => {
    console.error('Shared delivery build failed; no credentials were copied and nothing was published.'); process.exitCode = 1;
  });
}
