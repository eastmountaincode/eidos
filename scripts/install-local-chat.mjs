// Install only reviewed local-chat artifacts. Never replace hosted runner files,
// secrets, sessions, model weights or unrelated changes in the live checkout.
import assert from 'node:assert/strict';
import { access, copyFile, mkdir, readFile, chmod, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(homedir(), '.eidos');
assert.notEqual(source, target, 'Install from a clean tested worktree, not the live checkout.');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim();
const files = ['shared/local-chat-settings.mjs', 'shared/local-chat-settings.d.mts', 'services/telegram/src/local-chat.ts',
  'services/telegram/src/local-model.ts', 'services/telegram/launchd/ai.eidos.local-chat.plist',
  'services/telegram/launchd/ai.eidos.ollama.plist'];
const exists = async path => { try { await access(path); return true; } catch { return false; } };
for (const file of files) {
  const destination = resolve(target, file);
  if (!await exists(destination)) continue;
  const actual = await readFile(destination), next = await readFile(resolve(source, file));
  if (actual.equals(next)) continue;
  throw new Error(`Existing non-matching local-chat file: ${file}`);
}
await access(resolve(homedir(), '.ollama/models/manifests/registry.ollama.ai/library/qwen3.5/9b-q4_K_M'));
for (const name of ['ai.eidos.ollama', 'ai.eidos.local-chat']) {
  const path = resolve(homedir(), 'Library/LaunchAgents', `${name}.plist`);
  if (await exists(path)) assert.ok((await readFile(path)).equals(await readFile(resolve(source, 'services/telegram/launchd', `${name}.plist`))), `Existing unrelated LaunchAgent: ${name}`);
}
console.log(JSON.stringify({ source, target, revision, files, install: process.argv.includes('--install') }));
if (!process.argv.includes('--install')) process.exit(0);
const portOpen = await new Promise(resolve => {
  const socket = net.connect({ host: '127.0.0.1', port: 11434 });
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => { socket.destroy(); resolve(false); });
});
assert.equal(portOpen, false, 'Ollama is already listening; inspect ownership before changing the service.');
const backup = resolve(target, `backups/local-chat-${Date.now()}`);
await mkdir(backup, { recursive: true, mode: 0o700 });
const installed = [];
for (const file of files) {
  const destination = resolve(target, file);
  if (await exists(destination)) {
    const saved = resolve(backup, file);
    await mkdir(dirname(saved), { recursive: true, mode: 0o700 });
    await copyFile(destination, saved);
  }
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(resolve(source, file), destination);
  await chmod(destination, 0o600);
  installed.push({ file, sha256: createHash('sha256').update(await readFile(destination)).digest('hex') });
}
await mkdir(resolve(target, 'logs'), { recursive: true });
for (const name of ['ollama.log', 'ollama.err.log', 'local-chat.log', 'local-chat.err.log']) {
  const path = resolve(target, 'logs', name);
  if (!await exists(path)) await writeFile(path, '', { mode: 0o600, flag: 'wx' });
  await chmod(path, 0o600);
}
for (const name of ['ai.eidos.ollama', 'ai.eidos.local-chat']) {
  const destination = resolve(homedir(), 'Library/LaunchAgents', `${name}.plist`);
  await copyFile(resolve(source, 'services/telegram/launchd', `${name}.plist`), destination);
  await chmod(destination, 0o600);
  execFileSync('/bin/launchctl', ['bootstrap', `gui/${process.getuid()}`, destination]);
}
const reportPath = resolve(target, 'data/local-chat-release-20261208/install.json');
await mkdir(dirname(reportPath), { recursive: true, mode: 0o700 });
await writeFile(reportPath, JSON.stringify({ revision, installed_at: new Date().toISOString(), backup, installed }, null, 2), { mode: 0o600 });
console.log('Installed and started local-only consumer and loopback Ollama. Hosted services were not restarted.');
