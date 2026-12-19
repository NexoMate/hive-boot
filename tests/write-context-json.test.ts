import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ContextJsonError, writeContextJson } from '../scripts/write-context-json';

function workspace(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-context-json-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('appends rewritten descriptions to scoped context.json', t => {
  const ws = workspace(t);
  const file = writeContextJson({ workspace: ws, scope: 'alice', runId: 'run-1', phase: 'getting-started', userText: 'lam app quan ly', rewrittenText: 'Xay app quan ly don hang cho cua hang nho.', at: '2026-01-01T00:00:00Z' });
  assert.equal(file, path.join(ws, '~temp', 'alice', 'run-1', 'context.json'));
  writeContextJson({ workspace: ws, scope: 'alice', runId: 'run-1', phase: 'getting-started', userText: 'them bao cao', rewrittenText: 'Bo sung module bao cao doanh thu theo ngay.', at: '2026-01-01T00:01:00Z' });
  const log = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(log.version, 1);
  assert.equal(log.run_id, 'run-1');
  assert.equal(log.user_scope, 'alice');
  assert.equal(log.entries.length, 2);
  assert.equal(log.entries[0].rewritten_text, 'Xay app quan ly don hang cho cua hang nho.');
  assert.equal(log.entries[1].user_text, 'them bao cao');
});

test('rejects unsafe scope and mismatched existing log identity', t => {
  const ws = workspace(t);
  assert.throws(() => writeContextJson({ workspace: ws, scope: '../x', runId: 'run-1', userText: 'a', rewrittenText: 'b' }), ContextJsonError);
  const file = writeContextJson({ workspace: ws, scope: 'alice', runId: 'run-1', userText: 'a', rewrittenText: 'b' });
  const log = JSON.parse(fs.readFileSync(file, 'utf8'));
  log.run_id = 'other';
  fs.writeFileSync(file, JSON.stringify(log));
  assert.throws(() => writeContextJson({ workspace: ws, scope: 'alice', runId: 'run-1', userText: 'a2', rewrittenText: 'b2' }), ContextJsonError);
});

test('accepts realistic scoped ids with dashes', t => {
  const ws = workspace(t);
  const file = writeContextJson({
    workspace: ws,
    scope: 'u-d0b095a81a917eb7',
    runId: '1ed84710-aee1-4fb9-b0b4-6f698e65a92a',
    phase: 'getting_started',
    userText: 'Xác nhận mô tả hiện tại',
    rewrittenText: 'ShopMate la ung dung chat thuong mai dien tu.',
  });
  const log = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(log.user_scope, 'u-d0b095a81a917eb7');
  assert.equal(log.run_id, '1ed84710-aee1-4fb9-b0b4-6f698e65a92a');
});

test('CLI writes context.json', t => {
  const ws = workspace(t);
  const script = path.join(process.cwd(), 'scripts', 'write-context-json.ts');
  const result = spawnSync(process.execPath, ['--import', 'tsx', script, '--workspace', ws, '--scope', 'alice', '--run-id', 'run-1', '--phase', 'getting-started', '--user-text', 'mo ta tho', '--rewritten-text', 'Mo ta da duoc lam ro.'], { cwd: process.cwd(), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(fs.readFileSync(path.join(ws, '~temp', 'alice', 'run-1', 'context.json'), 'utf8'));
  assert.equal(out.entries[0].rewritten_text, 'Mo ta da duoc lam ro.');
});
