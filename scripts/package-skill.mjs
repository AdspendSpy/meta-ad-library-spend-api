#!/usr/bin/env node
// Packages skills as dist/<skill>.zip for upload to claude.ai (Settings -> Capabilities -> Skills).
// Usage: node scripts/package-skill.mjs [skill-name ...]   (default: rebuild-landing-page and remix-winning-ads)
// The skill folder is the top level inside each ZIP. No dependencies; uses the system zip binary.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const skillsDir = join(root, 'plugins', 'adspendspy', 'skills');
const distDir = join(root, 'dist');
const names = process.argv.slice(2).length ? process.argv.slice(2) : ['rebuild-landing-page', 'remix-winning-ads'];

mkdirSync(distDir, { recursive: true });
for (const skillName of names) {
  if (!/^[a-z0-9-]+$/.test(skillName) || !existsSync(join(skillsDir, skillName, 'SKILL.md'))) {
    console.error(`Missing ${join(skillsDir, skillName, 'SKILL.md')}`);
    process.exit(1);
  }
  const zipPath = join(distDir, `${skillName}.zip`);
  rmSync(zipPath, { force: true });
  execFileSync('/usr/bin/zip', ['-r', '-X', zipPath, skillName, '-x', '*.DS_Store'], { cwd: skillsDir, stdio: 'inherit' });
  console.log(`Wrote ${zipPath}`);
}
