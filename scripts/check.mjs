import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Syntax only: fixed source roots, no imports/execution, no .local/mydocs scanning.
const root = fileURLToPath(new URL('../', import.meta.url));
let count = 0;
async function check(directory) {
  for (const entry of (await fs.readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await check(file);
    else if (entry.isFile() && entry.name.endsWith('.mjs')) {
      execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' }); count++;
    }
  }
}
try {
  for (const name of ['bin', 'src', 'scripts', 'test']) await check(path.join(root, name));
  console.log('Syntax checked ' + count + ' modules');
} catch { console.error('Source syntax check failed'); process.exitCode = 1; }
