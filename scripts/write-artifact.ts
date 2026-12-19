import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';

export type ApplyTargetFormat = 'json' | 'yaml' | 'yml';
export type ApplyBase = {kind: 'absent'} | {kind: 'revision'; revision: string};
export type ApplyPayload = {inline: unknown} | {file: string};
export type ApplyTarget = {
  path: string;
  format: ApplyTargetFormat;
  base: ApplyBase;
  payload: ApplyPayload;
};
export type ApplyManifest = {
  version: 1;
  workspace: string;
  scope: string;
  run_id: string;
  cr_id: string;
  delta_id: string;
  approved_digest: string;
  snapshot: unknown;
  operation_record: string;
  dependencies?: Array<{path: string; digest: string}>;
  targets: ApplyTarget[];
};
export type ApplyOptions = {manifestPath: string; workspace?: string};
export type ApplyResult = {
  operationRecord: string;
  targets: Array<{path: string; digest: string}>;
  recordStatus?: 'applied' | 'record_write_failed';
  warning?: string;
};

export class ApplyManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApplyManifestError';
  }
}

type PreparedTarget = {
  target: ApplyTarget;
  destination: string;
  content: string;
  backup?: {content: Buffer; mode: number};
  createdDirs: string[];
};

function fail(label: string, error: unknown): never {
  if (error instanceof Error) throw new ApplyManifestError(`${label}: ${error.message}`);
  throw new ApplyManifestError(`${label}: ${String(error)}`);
}

function safeSegment(value: string): boolean {
  return typeof value === 'string' && value.length > 0 &&
    value !== '.' && value !== '..' &&
    !/[\\/\0]/u.test(value) &&
    !/[\u0000-\u001f\u007f]/u.test(value);
}

function isWithin(parent: string, candidate: string): boolean {
  const relative = path.relative(parent, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
}

function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function isHexDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function recursiveRealPath(target: string): string {
  const absolute = path.resolve(target);
  if (!fs.existsSync(absolute)) return recursiveRealPath(path.dirname(absolute));
  return fs.realpathSync(absolute);
}

function ensureDirectory(directory: string, boundary: string, created: string[]): void {
  if (fs.existsSync(directory)) {
    const real = fs.realpathSync(directory);
    if (!isWithin(boundary, real)) throw new ApplyManifestError('target parent escapes the expected boundary');
    return;
  }
  ensureDirectory(path.dirname(directory), boundary, created);
  try {
    fs.mkdirSync(directory, {mode: 0o700});
  } catch (error) {
    fail('Cannot create target directory', error);
  }
  created.push(directory);
  const real = fs.realpathSync(directory);
  if (!isWithin(boundary, real)) throw new ApplyManifestError('target parent escapes the expected boundary');
}

function loadManifest(options: ApplyOptions): {manifest: ApplyManifest; manifestPath: string; workspaceRoot: string} {
  if (!options.manifestPath) throw new ApplyManifestError('manifest path is required');
  const manifestPath = path.resolve(options.manifestPath);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as unknown;
  } catch (error) {
    fail('Cannot read apply manifest', error);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ApplyManifestError('apply manifest must be an object');
  const manifest = parsed as ApplyManifest;
  if (manifest.version !== 1) throw new ApplyManifestError('apply manifest version must be 1');
  if (!safeSegment(manifest.scope)) throw new ApplyManifestError('scope must be a safe path segment');
  if (!safeSegment(manifest.run_id)) throw new ApplyManifestError('run_id must be a safe path segment');
  if (typeof manifest.workspace !== 'string' || !path.isAbsolute(manifest.workspace)) throw new ApplyManifestError('workspace must be an absolute path');
  if (typeof manifest.operation_record !== 'string' || manifest.operation_record.length === 0) throw new ApplyManifestError('operation_record must be a non-empty string');
  if (typeof manifest.cr_id !== 'string' || typeof manifest.delta_id !== 'string') throw new ApplyManifestError('cr_id and delta_id must be strings');
  let workspaceRoot: string;
  try { workspaceRoot = fs.realpathSync(manifest.workspace); } catch (error) { fail('Cannot resolve workspace', error); }
  if (options.workspace) {
    let optionRoot: string;
    try { optionRoot = fs.realpathSync(options.workspace); } catch (error) { fail('Cannot resolve --workspace', error); }
    if (optionRoot !== workspaceRoot) throw new ApplyManifestError('workspace identity does not match manifest');
  }
  if (!isHexDigest(manifest.approved_digest)) throw new ApplyManifestError('approved_digest must be a sha256 hex digest');
  if (sha256(stableStringify(manifest.snapshot)) !== manifest.approved_digest) throw new ApplyManifestError('approved_digest does not match canonical snapshot');
  if (!Array.isArray(manifest.targets) || manifest.targets.length === 0) throw new ApplyManifestError('targets must be a non-empty array');
  for (const [index, target] of manifest.targets.entries()) {
    if (!target || typeof target !== 'object' || Array.isArray(target)) throw new ApplyManifestError(`targets[${index}] must be an object`);
    if (typeof target.path !== 'string' || target.path.length === 0) throw new ApplyManifestError(`targets[${index}].path must be a non-empty string`);
    if (!['json', 'yaml', 'yml'].includes(target.format)) throw new ApplyManifestError(`targets[${index}].format must be json, yaml or yml`);
    if (!target.base || typeof target.base !== 'object' || !['absent', 'revision'].includes(target.base.kind)) throw new ApplyManifestError(`targets[${index}].base must be absent or revision`);
    if (target.base.kind === 'revision' && !isHexDigest(target.base.revision)) throw new ApplyManifestError(`targets[${index}].base.revision must be a sha256 hex digest`);
    if (!target.payload || typeof target.payload !== 'object' || Array.isArray(target.payload) || (!('inline' in target.payload) && typeof (target.payload as {file?: unknown}).file !== 'string')) {
      throw new ApplyManifestError(`targets[${index}].payload must be inline or file`);
    }
  }
  if (manifest.dependencies !== undefined && !Array.isArray(manifest.dependencies)) throw new ApplyManifestError('dependencies must be an array');
  for (const [index, dependency] of (manifest.dependencies || []).entries()) {
    if (!dependency || typeof dependency !== 'object' || Array.isArray(dependency) || typeof dependency.path !== 'string' || !isHexDigest(dependency.digest)) {
      throw new ApplyManifestError(`dependencies[${index}] requires a path and sha256 digest`);
    }
  }
  return {manifest, manifestPath, workspaceRoot};
}

function readPayload(payload: ApplyPayload, manifestDir: string, format: ApplyTargetFormat): string {
  let raw: unknown;
  if (payload && typeof payload === 'object' && !Array.isArray(payload) && 'inline' in payload) {
    raw = payload.inline;
  } else if (payload && typeof payload === 'object' && !Array.isArray(payload) && typeof (payload as {file?: unknown}).file === 'string') {
    const file = path.resolve(manifestDir, (payload as {file: string}).file);
    const text = fs.readFileSync(file, 'utf8');
    raw = format === 'json' ? JSON.parse(text) : yaml.load(text);
  } else {
    throw new ApplyManifestError('payload must be inline or file');
  }
  if (format === 'json') {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed === null || typeof parsed !== 'object') throw new ApplyManifestError('JSON payload must be an object or array');
    return JSON.stringify(parsed, null, 2) + '\n';
  }
  const parsed = typeof raw === 'string' ? yaml.load(raw) : raw;
  if (parsed === null || typeof parsed !== 'object') throw new ApplyManifestError('YAML payload must represent an object or array');
  JSON.stringify(parsed, (_key, value) => {
    if (value !== null && typeof value === 'object' && !(Array.isArray(value))) {
      for (const nested of Object.values(value)) {
        if (nested !== null && typeof nested === 'object' && Object.getPrototypeOf(nested) !== Object.prototype && !Array.isArray(nested)) {
          throw new ApplyManifestError('YAML payload must use only JSON-compatible values');
        }
      }
    }
    return value;
  });
  return yaml.dump(parsed, {noRefs: true, lineWidth: -1});
}

function writeJsonAtomic(file: string, value: unknown): void {
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', {mode: 0o600});
    fs.renameSync(temp, file);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch { /* ignore */ }
    fail('Cannot write operation record', error);
  }
}

export function applyArtifacts(options: ApplyOptions): ApplyResult {
  const {manifest, manifestPath, workspaceRoot} = loadManifest(options);
  const masterRoot = path.join(workspaceRoot, 'master');
  let masterReal: string;
  if (fs.existsSync(masterRoot)) {
    try { masterReal = fs.realpathSync(masterRoot); } catch (error) { fail('Cannot resolve master boundary', error); }
    if (!isWithin(workspaceRoot, masterReal)) throw new ApplyManifestError('master boundary resolves outside the workspace');
  } else {
    masterReal = masterRoot;
  }
  const runRoot = path.join(workspaceRoot, '~temp', manifest.scope, manifest.run_id);
  const operationRecord = path.resolve(workspaceRoot, manifest.operation_record);
  if (!isWithin(runRoot, operationRecord)) throw new ApplyManifestError('operation record must be inside the scoped run directory');
  if (['apply.lock', 'context.json'].includes(path.basename(operationRecord))) throw new ApplyManifestError('operation record cannot overwrite a reserved run file');

  const targetPaths = new Set<string>();
  for (const target of manifest.targets) {
    if (typeof target.path !== 'string' || path.isAbsolute(target.path) || target.path.split(/[\\/]/u).some(part => part === '' || part === '.' || part === '..')) {
      throw new ApplyManifestError('target path must be a safe workspace-relative path');
    }
    const normalized = path.normalize(target.path).split(path.sep).join('/');
    if (targetPaths.has(normalized)) throw new ApplyManifestError('duplicate target path');
    for (const existing of targetPaths) {
      if (normalized.startsWith(`${existing}/`) || existing.startsWith(`${normalized}/`)) throw new ApplyManifestError('target paths cannot nest');
    }
    targetPaths.add(normalized);
    const expectedFormat = target.format === 'json' ? ['.json'] : target.format === 'yaml' || target.format === 'yml' ? ['.yaml', '.yml'] : [];
    if (expectedFormat.length === 0 || !expectedFormat.includes(path.extname(normalized).toLowerCase())) {
      throw new ApplyManifestError('target format and extension do not match');
    }
  }

  const dependencyPaths = new Set<string>();
  for (const dependency of manifest.dependencies || []) {
    if (typeof dependency?.path !== 'string' || path.isAbsolute(dependency.path) || !isHexDigest(dependency.digest)) {
      throw new ApplyManifestError('dependencies require a relative path and sha256 digest');
    }
    const normalized = path.normalize(dependency.path).split(path.sep).join('/');
    if (dependencyPaths.has(normalized)) throw new ApplyManifestError('duplicate dependency path');
    dependencyPaths.add(normalized);
  }

  ensureDirectory(runRoot, workspaceRoot, []);
  const lockPath = path.join(runRoot, 'apply.lock');
  let lockFd: number | undefined;
  try {
    lockFd = fs.openSync(lockPath, 'wx', 0o600);
  } catch (error) {
    fail('Cannot acquire apply lock; another apply may be running', error);
  }

  const prepared: Record<string, unknown> = {
    status: 'prepared',
    version: 1,
    run_id: manifest.run_id,
    user_scope: manifest.scope,
    cr_id: manifest.cr_id,
    delta_id: manifest.delta_id,
    approved_digest: manifest.approved_digest,
    targets: [],
  };

  let preparedWritten = false;
  let committed = false;
  const applied: Array<{path: string; digest: string}> = [];
  const staged: PreparedTarget[] = [];
  try {
    for (const dependency of manifest.dependencies || []) {
      const dependencyPath = path.resolve(workspaceRoot, dependency.path);
      const real = recursiveRealPath(dependencyPath);
      if (!isWithin(workspaceRoot, real) || !fs.existsSync(dependencyPath)) throw new ApplyManifestError('dependency is outside the workspace or missing');
      if (sha256(fs.readFileSync(dependencyPath)) !== dependency.digest) throw new ApplyManifestError('dependency digest mismatch');
    }

    for (const target of manifest.targets) {
      const normalized = path.normalize(target.path).split(path.sep).join('/');
      const destination = path.resolve(workspaceRoot, normalized);
      if (!isWithin(masterRoot, destination) || destination === masterRoot) throw new ApplyManifestError('target must be inside the master boundary');
      const content = readPayload(target.payload, path.dirname(manifestPath), target.format);
      const createdDirs: string[] = [];
      const parent = path.dirname(destination);
      ensureDirectory(parent, workspaceRoot, createdDirs);
      const realParent = fs.realpathSync(parent);
      if (!isWithin(workspaceRoot, realParent) || !isWithin(masterReal, realParent)) throw new ApplyManifestError('target parent escapes the master boundary');

      if (target.base.kind === 'absent') {
        if (fs.existsSync(destination)) throw new ApplyManifestError('absent base target already exists');
      } else if (target.base.kind === 'revision') {
        if (!fs.existsSync(destination) || !isHexDigest(target.base.revision)) throw new ApplyManifestError('revision base target is missing or invalid');
        const real = fs.realpathSync(destination);
        if (!isWithin(realParent, real)) throw new ApplyManifestError('target escapes its parent');
        if (sha256(fs.readFileSync(real)) !== target.base.revision) throw new ApplyManifestError('base revision mismatch');
      } else {
        throw new ApplyManifestError('unknown base kind');
      }

      const backup = fs.existsSync(destination)
        ? {content: fs.readFileSync(destination), mode: fs.statSync(destination).mode}
        : undefined;
      staged.push({target, destination, content, backup, createdDirs});
    }

    writeJsonAtomic(operationRecord, prepared);
    preparedWritten = true;

    for (const item of staged) {
      const temp = `${item.destination}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      try {
        fs.writeFileSync(temp, item.content, {mode: 0o600});
        fs.renameSync(temp, item.destination);
      } catch (error) {
        try { fs.unlinkSync(temp); } catch { /* ignore */ }
        throw new ApplyManifestError(`Cannot write ${item.target.path}: ${error instanceof Error ? error.message : String(error)}`);
      }
      applied.push({path: item.target.path, digest: sha256(fs.readFileSync(item.destination))});
    }

    committed = true;
    writeJsonAtomic(operationRecord, {...prepared, status: 'applied', targets: applied});
    return {operationRecord, targets: applied, recordStatus: 'applied'};
  } catch (error) {
    if (committed) {
      try {
        writeJsonAtomic(operationRecord, {
          ...prepared,
          status: 'uncertain',
          record_status: 'record_write_failed',
          error: error instanceof Error ? error.message : String(error),
          targets: applied,
        });
      } catch { /* masters are already committed; cannot finalize the record */ }
      return {
        operationRecord,
        targets: applied,
        recordStatus: 'record_write_failed',
        warning: 'Master targets were applied but the operation record could not be finalized; inspect the target files before retrying.',
      };
    }
    let rollbackError: unknown;
    for (const item of staged.slice().reverse()) {
      try {
        if (item.backup) {
          fs.writeFileSync(item.destination, item.backup.content);
          fs.chmodSync(item.destination, item.backup.mode);
        } else if (fs.existsSync(item.destination)) {
          fs.unlinkSync(item.destination);
        }
        for (const directory of item.createdDirs.slice().reverse()) {
          try { fs.rmdirSync(directory); } catch { /* keep non-empty dirs */ }
        }
      } catch (restoreError) {
        rollbackError = rollbackError || restoreError;
      }
    }
    if (preparedWritten) {
      try {
        writeJsonAtomic(operationRecord, {...prepared, status: rollbackError ? 'uncertain' : 'failed', error: error instanceof Error ? error.message : String(error), targets: []});
      } catch { /* cannot do more */ }
    }
    if (error instanceof ApplyManifestError) throw error;
    fail('Apply failed', error);
  } finally {
    if (lockFd !== undefined) {
      try { fs.closeSync(lockFd); } catch { /* ignore */ }
    }
    try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
  }
  throw new ApplyManifestError('Apply ended without a result');
}

type Parsed = ApplyOptions;

function parseArguments(args: string[]): Parsed {
  const values: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--manifest' || arg === '--workspace') {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) throw new ApplyManifestError(`Missing value for ${arg}`);
      values[arg] = value;
      i++;
    } else {
      throw new ApplyManifestError(`Unknown option: ${arg}\nUsage: write-artifact --manifest <path|@path> [--workspace <path>]`);
    }
  }
  const rawManifest = values['--manifest'];
  if (!rawManifest) throw new ApplyManifestError('Usage: write-artifact --manifest <path|@path> [--workspace <path>]');
  return {manifestPath: rawManifest.startsWith('@') ? rawManifest.slice(1) : rawManifest, workspace: values['--workspace']};
}

function main(args: string[]): number {
  try {
    const result = applyArtifacts(parseArguments(args));
    if (result.warning) console.error(result.warning);
    console.log(result.operationRecord);
    return 0;
  } catch (error) {
    if (error instanceof ApplyManifestError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

