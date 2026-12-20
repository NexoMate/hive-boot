import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';
import {
  ApplyManifest,
  ApplyManifestError,
  ApplyResult,
  applyArtifacts,
} from '../scripts/write-artifact';

function workspace(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-write-artifact-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const sorted = Object.keys(value as Record<string, unknown>).sort();
  return `{${sorted.map(key => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(',')}}`;
}

function validManifest(ws: string, overrides: Partial<ApplyManifest> = {}): ApplyManifest {
  const base: ApplyManifest = {
    version: 1,
    workspace: ws,
    scope: 'alice',
    run_id: 'run-1',
    cr_id: 'cr-1',
    delta_id: 'delta-1',
    approved_digest: '',
    snapshot: {cr_id: 'cr-1', delta_id: 'delta-1', targets: []},
    operation_record: `~temp/alice/run-1/operation.json`,
    targets: [
      {
        path: 'master/context/shared.json',
        format: 'json',
        base: {kind: 'absent'},
        payload: {inline: {project: {name: 'Demo'}}},
      },
      {
        path: 'master/context/phases/getting-started.yaml',
        format: 'yaml',
        base: {kind: 'absent'},
        payload: {inline: {phase: {id: 'getting_started'}, phases: [{id: 'shared_context'}]}},
      },
    ],
  };
  const merged = {...base, ...overrides} as ApplyManifest;
  merged.approved_digest = overrides.approved_digest || sha256(stable(merged.snapshot));
  return merged;
}

function manifestFile(ws: string, manifest: ApplyManifest, name = 'manifest.json'): string {
  const file = path.join(ws, '~temp', 'alice', 'run-1', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(manifest));
  return file;
}

function readOperation(ws: string): any {
  return JSON.parse(fs.readFileSync(path.join(ws, '~temp', 'alice', 'run-1', 'operation.json'), 'utf8'));
}

test('applyArtifacts writes JSON and YAML payloads to nested master paths', t => {
  const ws = workspace(t);
  const manifest = validManifest(ws);
  const file = manifestFile(ws, manifest);
  const result = applyArtifacts({manifestPath: file});

  assert.equal(result.operationRecord, path.join(ws, '~temp', 'alice', 'run-1', 'operation.json'));
  assert.equal(result.targets.length, 2);
  for (const target of result.targets) {
    assert.match(target.digest, /^[a-f0-9]{64}$/);
    assert.equal(target.digest, sha256(fs.readFileSync(path.join(ws, target.path))));
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ws, 'master/context/shared.json'), 'utf8')), {project: {name: 'Demo'}});
  assert.deepEqual(yaml.load(fs.readFileSync(path.join(ws, 'master/context/phases/getting-started.yaml'), 'utf8')), {phase: {id: 'getting_started'}, phases: [{id: 'shared_context'}]});
  assert.ok(fs.existsSync(path.join(ws, 'master/context/phases')));
});

test('applyArtifacts preserves context log and records applied status', t => {
  const ws = workspace(t);
  const manifest = validManifest(ws);
  const file = manifestFile(ws, manifest);
  const contextPath = path.join(ws, '~temp', 'alice', 'run-1', 'context.json');
  fs.writeFileSync(contextPath, JSON.stringify({version: 1, entries: [{rewritten_text: 'keep me'}]}));
  const result = applyArtifacts({manifestPath: file});
  const operation = readOperation(ws);

  assert.deepEqual(JSON.parse(fs.readFileSync(contextPath, 'utf8')), {version: 1, entries: [{rewritten_text: 'keep me'}]});
  assert.equal(operation.status, 'applied');
  assert.equal(operation.approved_digest, manifest.approved_digest);
  assert.equal(operation.cr_id, 'cr-1');
  assert.equal(operation.delta_id, 'delta-1');
  assert.deepEqual(operation.targets.map((item: any) => item.digest), result.targets.map(item => item.digest));
});

test('applyArtifacts rejects a wrong approved digest before writing', t => {
  const ws = workspace(t);
  const manifest = validManifest(ws, {approved_digest: sha256('wrong')});
  const file = manifestFile(ws, manifest);

  assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError);
  assert.ok(!fs.existsSync(path.join(ws, 'master')));
});

test('applyArtifacts rejects a changed base revision before writing', t => {
  const ws = workspace(t);
  const target = path.join(ws, 'master/context/shared.json');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, '{"old":true}');
  const manifest = validManifest(ws, {
    targets: [{
      path: 'master/context/shared.json',
      format: 'json',
      base: {kind: 'revision', revision: sha256('stale')},
      payload: {inline: {new: true}},
    }],
  });
  const file = manifestFile(ws, manifest);

  assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError);
  assert.equal(fs.readFileSync(target, 'utf8'), '{"old":true}');
});

test('applyArtifacts accepts a correct base revision', t => {
  const ws = workspace(t);
  const target = path.join(ws, 'master/context/shared.json');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const before = '{"old":true}\n';
  fs.writeFileSync(target, before);
  const manifest = validManifest(ws, {
    targets: [{
      path: 'master/context/shared.json',
      format: 'json',
      base: {kind: 'revision', revision: sha256(before)},
      payload: {inline: {new: true}},
    }],
  });
  const file = manifestFile(ws, manifest);

  const result = applyArtifacts({manifestPath: file});
  assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), {new: true});
  assert.match(result.targets[0].digest, /^[a-f0-9]{64}$/);
});

test('applyArtifacts rejects an absent-base target that already exists', t => {
  const ws = workspace(t);
  const target = path.join(ws, 'master/context/shared.json');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, 'occupied');
  const manifest = validManifest(ws, {targets: [validManifest(ws).targets[0]]});
  const file = manifestFile(ws, manifest);

  assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError);
  assert.equal(fs.readFileSync(target, 'utf8'), 'occupied');
});

test('applyArtifacts rejects a wrong dependency digest', t => {
  const ws = workspace(t);
  const dependency = path.join(ws, 'master/context/dependency.json');
  fs.mkdirSync(path.dirname(dependency), { recursive: true });
  fs.writeFileSync(dependency, '{}');
  const manifest = validManifest(ws, {
    dependencies: [{path: 'master/context/dependency.json', digest: sha256('wrong')}],
  });
  const file = manifestFile(ws, manifest);

  assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError);
  assert.ok(!fs.existsSync(path.join(ws, 'master/context/shared.json')));
});

test('applyArtifacts rejects unsafe target paths', t => {
  const ws = workspace(t);
  const badPaths = ['../escape.json', 'master/../escape.json', '/tmp/escape.json'];
  for (const badPath of badPaths) {
    const manifest = validManifest(ws, {
      targets: [{path: badPath, format: 'json', base: {kind: 'absent'}, payload: {inline: {x: 1}}}],
    });
    const file = manifestFile(ws, manifest, `manifest-${sha256(badPath).slice(0, 8)}.json`);
    assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError, badPath);
  }
  assert.ok(!fs.existsSync(path.join(ws, 'master')));
});

test('applyArtifacts rejects format and extension mismatch', t => {
  const ws = workspace(t);
  const manifest = validManifest(ws, {
    targets: [{path: 'master/context/shared.yaml', format: 'json', base: {kind: 'absent'}, payload: {inline: {x: 1}}}],
  });
  const file = manifestFile(ws, manifest);

  assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError);
  assert.ok(!fs.existsSync(path.join(ws, 'master')));
});

test('applyArtifacts rejects a symlinked parent escaping master', t => {
  const ws = workspace(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-write-artifact-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const link = path.join(ws, 'master');
  try {
    fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (['EACCES', 'EPERM', 'ENOTSUP'].includes(code ?? '')) {
      t.skip(`symlink creation unavailable: ${code}`);
      return;
    }
    throw error;
  }
  const manifest = validManifest(ws);
  const file = manifestFile(ws, manifest);

  assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError);
  assert.equal(fs.readdirSync(outside).length, 0);
});

test('applyArtifacts rejects duplicate and nested target paths', t => {
  const ws = workspace(t);
  for (const targetPath of ['master/context/shared.json', 'master/context']) {
    const manifest = validManifest(ws, {
      targets: [
        {path: 'master/context/shared.json', format: 'json', base: {kind: 'absent'}, payload: {inline: {x: 1}}},
        {path: targetPath, format: 'json', base: {kind: 'absent'}, payload: {inline: {x: 2}}},
      ],
    });
    const file = manifestFile(ws, manifest, `manifest-${sha256(targetPath).slice(0, 8)}.json`);
    assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError, targetPath);
  }
  assert.ok(!fs.existsSync(path.join(ws, 'master')));
});

test('applyArtifacts rejects invalid JSON, invalid YAML and YAML date payloads', t => {
  const ws = workspace(t);
  const manifestDir = path.join(ws, '~temp', 'alice', 'run-1');
  fs.mkdirSync(manifestDir, { recursive: true });
  fs.writeFileSync(path.join(manifestDir, 'date.yaml'), 'created: 2026-01-01\n');
  const badPayloads: Array<{format: 'json' | 'yaml'; payload: {inline: unknown} | {file: string}}> = [
    {format: 'json', payload: {inline: 'not json object'}},
    {format: 'yaml', payload: {inline: 'a: [unterminated'}},
    {format: 'yaml', payload: {file: 'date.yaml'}},
  ];
  for (const [index, item] of badPayloads.entries()) {
    const manifest = validManifest(ws, {
      targets: [{path: `master/context/bad-${index}.${item.format}`, format: item.format, base: {kind: 'absent'}, payload: item.payload}],
    });
    const file = manifestFile(ws, manifest, `manifest-${index}.json`);
    assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError, `payload-${index}`);
  }
  assert.ok(!fs.existsSync(path.join(ws, 'master')));
});

test('applyArtifacts rejects an existing lock without stealing it', t => {
  const ws = workspace(t);
  const lock = path.join(ws, '~temp', 'alice', 'run-1', 'apply.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.writeFileSync(lock, 'held by another process');
  const manifest = validManifest(ws);
  const file = manifestFile(ws, manifest);

  assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'held by another process');
  assert.ok(!fs.existsSync(path.join(ws, 'master')));
});

test('applyArtifacts rolls back earlier targets when a later target write fails', t => {
  const ws = workspace(t);
  const first = path.join(ws, 'master/context/first.json');
  const secondParent = path.join(ws, 'master/context/second');
  fs.mkdirSync(path.dirname(first), { recursive: true });
  fs.writeFileSync(first, '{"first":1}');
  fs.writeFileSync(secondParent, 'not a directory');
  const firstBefore = fs.readFileSync(first);
  const manifest = validManifest(ws, {
    targets: [
      {path: 'master/context/first.json', format: 'json', base: {kind: 'revision', revision: sha256(firstBefore)}, payload: {inline: {first: 2}}},
      {path: 'master/context/second/target.json', format: 'json', base: {kind: 'absent'}, payload: {inline: {second: 1}}},
    ],
  });
  const file = manifestFile(ws, manifest);

  assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError);
  assert.deepEqual(fs.readFileSync(first), firstBefore);
  assert.notEqual(readOperation(ws).status, 'applied');
});

test('applyArtifacts rejects workspace identity mismatch from options', t => {
  const ws = workspace(t);
  const other = workspace(t);
  const manifest = validManifest(ws);
  const file = manifestFile(ws, manifest);

  assert.throws(() => applyArtifacts({manifestPath: file, workspace: other}), ApplyManifestError);
  assert.ok(!fs.existsSync(path.join(ws, 'master')));
});

function runCli(args: string[]): {status: number | null; stdout: string; stderr: string} {
  const result = spawnSync(process.execPath, ['--import', 'tsx', path.join(process.cwd(), 'scripts', 'write-artifact.ts'), ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  return {status: result.status, stdout: result.stdout || '', stderr: result.stderr || ''};
}

test('CLI applies a valid manifest and prints the operation record', t => {
  const ws = workspace(t);
  const manifest = validManifest(ws);
  const file = manifestFile(ws, manifest);
  const result = runCli(['--manifest', `@${file}`]);

  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(path.join(ws, '~temp', 'alice', 'run-1', 'operation.json')));
  assert.equal(readOperation(ws).status, 'applied');
});

test('CLI rejects a mismatched --workspace before writing', t => {
  const ws = workspace(t);
  const other = workspace(t);
  const manifest = validManifest(ws);
  const file = manifestFile(ws, manifest);
  const result = runCli(['--manifest', `@${file}`, '--workspace', other]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /workspace identity/i);
  assert.ok(!fs.existsSync(path.join(ws, 'master')));
});

test('CLI rejects unknown flags with usage text', t => {
  const result = runCli(['--bogus']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage: write-artifact --manifest <path\|@path> \[--workspace <path>\]|Unknown option/);
});

test('applyArtifacts rejects an operation record that collides with context.json', t => {
  const ws = workspace(t);
  const contextPath = path.join(ws, '~temp', 'alice', 'run-1', 'context.json');
  fs.mkdirSync(path.dirname(contextPath), { recursive: true });
  fs.writeFileSync(contextPath, JSON.stringify({version: 1, entries: [{rewritten_text: 'keep me'}]}));
  const manifest = validManifest(ws, {operation_record: '~temp/alice/run-1/context.json'});
  const file = manifestFile(ws, manifest);

  assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError);
  assert.equal(fs.readFileSync(contextPath, 'utf8'), JSON.stringify({version: 1, entries: [{rewritten_text: 'keep me'}]}));
});

test('applyArtifacts rejects malformed manifest fields with ApplyManifestError', t => {
  const ws = workspace(t);
  const malformed: unknown[] = [
    {...validManifest(ws), operation_record: undefined},
    {...validManifest(ws), targets: [null]},
    {...validManifest(ws), targets: [{path: 'master/context/x.json', format: 'json', payload: {inline: {}}}]},
    {...validManifest(ws), targets: [{path: 'master/context/x.json', format: 'json', base: {kind: 'absent'}}]},
    {...validManifest(ws), dependencies: [null]},
  ];
  for (const [index, value] of malformed.entries()) {
    const file = manifestFile(ws, value as ApplyManifest, `malformed-${index}.json`);
    assert.throws(() => applyArtifacts({manifestPath: file}), ApplyManifestError, `malformed-${index}`);
  }
});

test('applyArtifacts keeps applied masters when the final operation record write fails', t => {
  const ws = workspace(t);
  const manifest = validManifest(ws);
  const file = manifestFile(ws, manifest);
  const appliedRecord = path.join(ws, '~temp', 'alice', 'run-1', 'operation.json');
  const original = fs.writeFileSync;
  (fs as unknown as {writeFileSync: typeof fs.writeFileSync}).writeFileSync = ((target: fs.PathOrFileDescriptor, data: string | Uint8Array, options?: fs.WriteFileOptions) => {
    if (typeof target === 'string' && target.startsWith(`${appliedRecord}.tmp-`) && String(data).includes('"applied"')) {
      throw new Error('simulated record write failure');
    }
    return original(target, data, options);
  }) as typeof fs.writeFileSync;
  try {
    const result = applyArtifacts({manifestPath: file}) as ApplyResult & {recordStatus?: string};
    assert.equal((result as any).recordStatus, 'record_write_failed');
    assert.match((result as any).warning || '', /record/i);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ws, 'master/context/shared.json'), 'utf8')), {project: {name: 'Demo'}});
    assert.notEqual((() => { try { return readOperation(ws).status; } catch { return 'missing'; } })(), 'applied');
  } finally {
    (fs as unknown as {writeFileSync: typeof fs.writeFileSync}).writeFileSync = original;
  }
});
