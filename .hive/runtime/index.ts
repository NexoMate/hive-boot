import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import yaml from 'js-yaml';
import * as resolver from './resolver';

export type JsonPrimitive = null | boolean | number | string;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export type PointerOperation = 'add' | 'replace' | 'remove';

export class RuntimeError extends Error {}
export class ValueError extends Error {}
export class KeyError extends Error { constructor(key: string) { super(key); this.name = 'KeyError'; } }
export class RevisionConflict extends RuntimeError {}
export class UnknownApproval extends RuntimeError {}
export class OperationUncertain extends RuntimeError {}

export interface CandidateTarget { path?: string; pointer?: string; op?: string; operation?: string; value?: JsonValue }
export interface Candidate { targets?: CandidateTarget[]; operations?: CandidateTarget[] }
export interface ApprovedDelta { approval_id: string; approvalId: string; snapshot: JsonValue; digest: string; base_revision: JsonPrimitive | null; master: JsonPrimitive | null }
export interface VerifyOptions { registry?: RevisionRegistry; master_path?: string; file_content?: JsonValue; allowAbsent?: boolean }
export interface GuardedWriteOptions { operationJournal?: string }
export interface DiagramProvenanceItem { id: string; path: string; digest: string }
export interface ProvenanceRecord {
  master_path: string; masterPath: string; artifact_type: JsonPrimitive; artifactType: JsonPrimitive;
  artifact_id: JsonPrimitive; artifactId: JsonPrimitive; revision: JsonPrimitive; applied_cr_id: JsonPrimitive;
  appliedCrId: JsonPrimitive; applied_delta_id: JsonPrimitive; appliedDeltaId: JsonPrimitive; digest: JsonPrimitive; operation: JsonPrimitive;
  applied_at?: JsonPrimitive;
  diagrams?: DiagramProvenanceItem[];
}
export interface ProvenanceOptions {
  masterPath?: string; master_path?: string; artifactType?: string; artifact_type?: string; artifactId?: string; artifact_id?: string;
  revision?: string; appliedCrId?: string; applied_cr_id?: string; appliedDeltaId?: string; applied_delta_id?: string;
  digest?: string; operation?: string;
  diagrams?: DiagramProvenanceItem[];
}
export interface OperationState { result_state?: string; evidence?: JsonValue[]; [key: string]: JsonValue | undefined }

export function canonicalJsonBytes(value: JsonValue): Buffer {
  if (typeof value === 'undefined') throw new TypeError('cannot canonicalize undefined');
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('non-finite JSON number');
  const normalized = JSON.parse(JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === 'number' && !Number.isFinite(item)) throw new TypeError('non-finite JSON number');
    return item;
  })) as JsonValue;
  const sort = (item: JsonValue): JsonValue => {
    if (Array.isArray(item)) return item.map(sort);
    if (item && typeof item === 'object') {
      return Object.keys(item).sort().reduce<JsonObject>((out, key) => { out[key] = sort((item as JsonObject)[key]); return out; }, {});
    }
    return item;
  };
  return Buffer.from(JSON.stringify(sort(normalized)), 'utf8');
}

export function sha256Hex(value: Buffer | string | JsonValue): string {
  const data = Buffer.isBuffer(value) ? value : typeof value === 'string' ? Buffer.from(value, 'utf8') : canonicalJsonBytes(value);
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function contentRevision(filePath?: string | null, candidate?: JsonValue): string {
  if (candidate === undefined && filePath && typeof filePath === 'object') return sha256Hex(filePath as JsonValue);
  if (candidate !== undefined) return sha256Hex(candidate);
  if (!filePath) return 'absent';
  if (!fs.existsSync(filePath)) return 'absent';
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') return sha256Hex(JSON.parse(fs.readFileSync(filePath, 'utf8')) as JsonValue);
  if (ext === '.yaml' || ext === '.yml') return sha256Hex(yaml.load(fs.readFileSync(filePath, 'utf8')) as JsonValue);
  return sha256Hex(fs.readFileSync(filePath));
}

export function diagramCompanionDigest(filePath: string): string {
  const bytes = fs.readFileSync(filePath);
  const lines = bytes.toString('utf8').split(/\r?\n/);
  let blocks = 0;
  let open = false;
  for (const line of lines) {
    if (!open && /^\s*```mermaid\s*$/.test(line)) { blocks += 1; open = true; }
    else if (open && /^\s*```\s*$/.test(line)) { open = false; }
  }
  if (open) throw new ValueError('diagram companion has an unclosed mermaid fence');
  if (blocks !== 1) throw new ValueError(`diagram companion must contain exactly one mermaid block, found ${blocks}`);
  return sha256Hex(bytes);
}

export function strictPointer(pointer: string): string[] {
  if (typeof pointer !== 'string') throw new TypeError('JSON Pointer must be a string');
  if (pointer === '') return [];
  if (!pointer.startsWith('/')) throw new ValueError('JSON Pointer must be empty or start with "/"');
  return pointer.slice(1).split('/').map((raw) => {
    let out = '';
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] !== '~') out += raw[i];
      else {
        if (i + 1 >= raw.length || !['0', '1'].includes(raw[i + 1])) throw new ValueError('invalid JSON Pointer escape');
        out += raw[i + 1] === '0' ? '~' : '/'; i++;
      }
    }
    return out;
  });
}
export const parseJsonPointer = strictPointer;

function arrayIndex(token: string, length: number, allowEnd = false): number {
  if (token === '-') { if (allowEnd) return length; throw new ValueError("'-' is only valid for array add"); }
  if (token === '' || (token.length > 1 && token.startsWith('0')) || !/^\d+$/.test(token)) throw new ValueError('invalid array index');
  return Number(token);
}

export function applyJsonPointer(document: JsonValue, pointer: string, operation: PointerOperation | string, value?: JsonValue): JsonValue {
  const action = String(operation).toLowerCase();
  if (!['add', 'replace', 'remove'].includes(action)) throw new ValueError('operation must be add, replace, or remove');
  const result = structuredClone(document); const tokens = strictPointer(pointer);
  if (tokens.length === 0) {
    if (action === 'remove') throw new ValueError('cannot remove the root document');
    if (action === 'replace') throw new ValueError('root replace is not supported; use a candidate add');
    if (value === undefined) throw new ValueError('value is required for add');
    return structuredClone(value);
  }
  let current: JsonValue = result;
  for (const token of tokens.slice(0, -1)) {
    if (current && typeof current === 'object' && !Array.isArray(current)) {
      if (!Object.prototype.hasOwnProperty.call(current, token)) throw new KeyError(token);
      const next = (current as JsonObject)[token];
      if (next === undefined) throw new KeyError(token);
      current = next;
    } else if (Array.isArray(current)) {
      const index = arrayIndex(token, current.length); if (index >= current.length) throw new RangeError('array index out of range'); const next = current[index]; if (next === undefined) throw new RangeError('array index out of range'); current = next;
    } else throw new KeyError('path traverses a non-container');
  }
  const final = tokens[tokens.length - 1];
  if (current && typeof current === 'object' && !Array.isArray(current)) {
    const object = current as JsonObject;
    if (action === 'add') { if (value === undefined) throw new ValueError('value is required for add'); object[final] = structuredClone(value); }
    else if (action === 'replace') { if (value === undefined) throw new ValueError('value is required for replace'); if (!Object.prototype.hasOwnProperty.call(object, final)) throw new KeyError(final); object[final] = structuredClone(value); }
    else { if (!Object.prototype.hasOwnProperty.call(object, final)) throw new KeyError(final); delete object[final]; }
  } else if (Array.isArray(current)) {
    if (action === 'remove') { const index = arrayIndex(final, current.length); if (index >= current.length) throw new RangeError('array index out of range'); current.splice(index, 1); }
    else { const index = arrayIndex(final, current.length, action === 'add'); if (action === 'add') { if (value === undefined) throw new ValueError('value is required for add'); if (index > current.length) throw new RangeError('array index out of range'); current.splice(index, 0, structuredClone(value)); } else { if (value === undefined) throw new ValueError('value is required for replace'); if (index >= current.length) throw new RangeError('array index out of range'); current[index] = structuredClone(value); } }
  } else throw new TypeError('JSON Pointer parent must be an object or array');
  return result;
}

export const jsonPointerAdd = (doc: JsonValue, pointer: string, value: JsonValue): JsonValue => applyJsonPointer(doc, pointer, 'add', value);
export const jsonPointerReplace = (doc: JsonValue, pointer: string, value: JsonValue): JsonValue => applyJsonPointer(doc, pointer, 'replace', value);
export const jsonPointerRemove = (doc: JsonValue, pointer: string): JsonValue => applyJsonPointer(doc, pointer, 'remove');

export function applyCandidate(base: JsonValue, candidate: Candidate | CandidateTarget[]): JsonValue {
  const operations = Array.isArray(candidate) ? candidate : candidate && typeof candidate === 'object' ? candidate.targets ?? candidate.operations : undefined;
  if (!operations) throw new ValueError('candidate must contain targets or operations');
  let result = structuredClone(base);
  for (const operation of operations) {
    if (!operation || typeof operation !== 'object') throw new TypeError('candidate operation must be an object');
    const pointer = operation.path ?? operation.pointer; const action = operation.op ?? operation.operation;
    if (pointer === undefined || action === undefined) throw new ValueError('candidate operation requires path and op');
    if (!['add', 'replace', 'remove'].includes(action)) throw new ValueError('candidate operation must be add, replace, or remove');
    result = action === 'remove' ? applyJsonPointer(result, pointer, action) : applyJsonPointer(result, pointer, action, operation.value);
  }
  return result;
}

export function freezeApprovedDelta(approvalIdOrOptions: string | { approvalId?: string; approvedId?: string; apapprovalId?: string; delta?: JsonValue }, delta?: JsonValue, maybeApprovedId?: string): ApprovedDelta {
  let approvalId = typeof approvalIdOrOptions === 'string' ? approvalIdOrOptions : approvalIdOrOptions.apapprovalId ?? approvalIdOrOptions.approvalId ?? approvalIdOrOptions.approvedId;
  if (typeof approvalIdOrOptions === 'object') delta = delta ?? approvalIdOrOptions.delta;
  if (maybeApprovedId !== undefined) approvalId = maybeApprovedId;
  if (approvalId === undefined) throw new TypeError('approval id is required');
  if (delta === undefined) throw new TypeError('delta is required');
  const snapshot = structuredClone(delta); const object = snapshot as JsonObject;
  return { approval_id: approvalId, approvalId, snapshot, digest: sha256Hex(snapshot), base_revision: (object.base_revision as JsonPrimitive) ?? null, master: (object.master as JsonPrimitive) ?? null };
}

export function verifyApprovedDelta(approvalId: string, approval: ApprovedDelta | undefined, delta: JsonValue, options: VerifyOptions = {}): true {
  if (!approval || typeof approval !== 'object') throw new UnknownApproval('unknown approval');
  const approvedId = approval.approval_id ?? approval.approvalId;
  if (approvedId !== undefined && approvedId !== approvalId) throw new UnknownApproval('unknown approval');
  if (sha256Hex(delta) !== approval.digest) throw new ValueError('approved delta digest mismatch');
  const snapshot = approval.snapshot as JsonObject;
  if (snapshot && snapshot.base_revision !== undefined && snapshot.base_revision !== null) {
    const baseRevision = snapshot.base_revision;
    const isAbsent = typeof baseRevision === 'object' && baseRevision !== null && (baseRevision as JsonObject).kind === 'absent';
    if (isAbsent) {
      if (!options.allowAbsent) throw new RevisionConflict('revision conflict');
    } else {
      let checked = false;
      if (options.registry) {
        const master = snapshot.master ? String(snapshot.master) : options.master_path;
        if (master) {
          checked = true;
          const current = options.registry.get(master);
          if (current === undefined) throw new RevisionConflict('revision conflict');
          if (current !== baseRevision) throw new RevisionConflict('revision conflict');
        }
      }
      if (options.master_path && options.file_content !== undefined) {
        checked = true;
        if (sha256Hex(options.file_content) !== baseRevision) throw new RevisionConflict('revision conflict');
      }
      if (!checked) throw new RevisionConflict('revision conflict');
    }
  }
  return true;
}

function readJsonFile(filePath: string, fallback: JsonValue): JsonValue { try { return JSON.parse(fs.readFileSync(filePath, 'utf8')) as JsonValue; } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback; throw error; } }
function fsyncDirectory(directory: string): void {
  if (process.platform === 'win32') return;
  const descriptor = fs.openSync(directory, 'r');
  try { fs.fsyncSync(descriptor); } finally { fs.closeSync(descriptor); }
}
function writeJsonAtomic(filePath: string, value: JsonValue): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    fs.writeFileSync(tempPath, JSON.stringify(value, null, 2) + '\n', 'utf8');
    fsyncFile(tempPath);
    fs.renameSync(tempPath, filePath);
    fsyncDirectory(path.dirname(filePath));
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
}

export class RevisionRegistry { constructor(public readonly path: string) {} get(key: string): JsonValue | undefined { const data = readJsonFile(this.path, {}) as JsonObject; return data[key]; } set(key: string, value: JsonValue): void { const data = readJsonFile(this.path, {}) as JsonObject; data[key] = value; writeJsonAtomic(this.path, data); } }
export class MasterProvenanceRegistry {
  constructor(public readonly path: string) {}
  recordApply(options: ProvenanceOptions): ProvenanceRecord {
    const masterPath = options.master_path ?? options.masterPath; if (!masterPath) throw new ValueError('master_path is required');
    const record: ProvenanceRecord = { master_path: masterPath, masterPath, artifact_type: options.artifact_type ?? options.artifactType ?? null, artifactType: options.artifact_type ?? options.artifactType ?? null, artifact_id: options.artifact_id ?? options.artifactId ?? null, artifactId: options.artifact_id ?? options.artifactId ?? null, revision: options.revision ?? null, applied_cr_id: options.applied_cr_id ?? options.appliedCrId ?? null, appliedCrId: options.applied_cr_id ?? options.appliedCrId ?? null, applied_delta_id: options.applied_delta_id ?? options.appliedDeltaId ?? null, appliedDeltaId: options.applied_delta_id ?? options.appliedDeltaId ?? null, digest: options.digest ?? null, operation: options.operation ?? null };
    if (options.diagrams !== undefined) record.diagrams = structuredClone(options.diagrams);
    const data = readJsonFile(this.path, {}) as JsonObject; data[masterPath] = record as unknown as JsonValue; writeJsonAtomic(this.path, data); return record;
  }
  get(masterPath: string): ProvenanceRecord | undefined { const data = readJsonFile(this.path, {}) as JsonObject; return data[masterPath] as unknown as ProvenanceRecord | undefined; }
}

export function canCleanupCr(crId: string, registry?: MasterProvenanceRegistry, context: { cr?: { phases?: { state?: string }[] }; deltas?: { applied?: boolean }[] } = {}): boolean {
  if (context.cr && Array.isArray(context.cr.phases) && context.cr.phases.some((phase) => phase.state !== 'completed')) return false;
  if (Array.isArray(context.deltas) && context.deltas.some((delta) => delta.applied !== true)) return false;
  if (registry) { const data = readJsonFile(registry.path, {}) as JsonObject; for (const record of Object.values(data)) { const item = record as unknown as JsonObject; if ((item.applied_cr_id ?? item.appliedCrId) === crId) return false; } }
  return true;
}

export function recordOperationState(filePath: string, state: OperationState): void { writeJsonAtomic(filePath, state as unknown as JsonValue); }
export function loadOperationState(filePath: string): OperationState | null { return readJsonFile(filePath, null) as unknown as OperationState | null; }
export function guardOperationReapply(filePath: string, replay: () => JsonValue | void): JsonValue | void { const state = loadOperationState(filePath); if (state?.result_state === 'uncertain') throw new OperationUncertain('operation result is uncertain; blind reapply is forbidden'); return replay(); }

function acquireLock(lockPath: string): void {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true }); const deadline = Date.now() + 5000;
  while (true) { try { fs.mkdirSync(lockPath); return; } catch (error) { const code = (error as NodeJS.ErrnoException).code; if (code !== 'EEXIST') throw error; if (Date.now() >= deadline) throw new Error('timed out acquiring local advisory lock'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); } }
}
function fsyncFile(filePath: string): void { const descriptor = fs.openSync(filePath, 'r+'); try { fs.fsyncSync(descriptor); } finally { fs.closeSync(descriptor); } }

export function guardedWrite(writes: Record<string, JsonValue | string>, guards: Record<string, string> = {}, lockPath?: string, encodings: Record<string, BufferEncoding> = {}, options: GuardedWriteOptions = {}): Record<string, string> {
  if (!lockPath) throw new TypeError('lock_path is required');
  if (!writes || typeof writes !== 'object') throw new TypeError('writes must be an object');
  if (typeof encodings === 'string') encodings = {};
  const entries = Object.entries(writes); if (entries.length === 0) return {};
  if (entries.length > 1 && !options.operationJournal) throw new TypeError('operationJournal is required for multi-file writes');
  acquireLock(lockPath); const originals = new Map<string, Buffer | null>(); const tempFiles = new Map<string, string>();
  const journalPath = options.operationJournal;
  try {
    const revisions: Record<string, string> = {};
    for (const [filePath, guard] of Object.entries(guards)) { if (guard !== contentRevision(filePath)) throw new RevisionConflict('revision conflict'); }
    for (const [filePath] of entries) {
      originals.set(filePath, fs.existsSync(filePath) ? fs.readFileSync(filePath) : null); fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tempPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
      fs.writeFileSync(tempPath, writes[filePath] as string | NodeJS.ArrayBufferView, encodings[filePath] ?? 'utf8'); fsyncFile(tempPath); tempFiles.set(filePath, tempPath);
    }
    if (journalPath) {
      writeJsonAtomic(journalPath, {
        result_state: 'prepared', status: 'prepared',
        originals: Array.from(originals, ([filePath, original]) => ({ file: filePath, exists: original !== null, content: original === null ? null : original.toString('base64') })),
        temp: Array.from(tempFiles, ([filePath, tempPath]) => ({ file: filePath, temp: tempPath })),
      } as unknown as JsonValue);
      writeJsonAtomic(journalPath, {
        result_state: 'uncertain', status: 'renaming',
        originals: Array.from(originals, ([filePath, original]) => ({ file: filePath, exists: original !== null, content: original === null ? null : original.toString('base64') })),
        temp: Array.from(tempFiles, ([filePath, tempPath]) => ({ file: filePath, temp: tempPath })),
      } as unknown as JsonValue);
    }
    try { for (const [filePath, tempPath] of tempFiles) fs.renameSync(tempPath, filePath); }
    catch (error) {
      const journalOriginals = Array.from(originals, ([filePath, original]) => ({ file: filePath, exists: original !== null, content: original === null ? null : original.toString('base64') }));
      const journalTemps = Array.from(tempFiles, ([filePath, tempPath]) => ({ file: filePath, temp: tempPath }));
      if (journalPath) writeJsonAtomic(journalPath, { result_state: 'uncertain', status: 'rollback_required', originals: journalOriginals, temp: journalTemps } as unknown as JsonValue);
      for (const [filePath, original] of originals) {
        if (original === null) { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); }
        else fs.writeFileSync(filePath, original);
      }
      if (journalPath) writeJsonAtomic(journalPath, { result_state: 'completed', status: 'rolled_back', originals: journalOriginals, temp: journalTemps } as unknown as JsonValue);
      throw new OperationUncertain(`multi-file write failed and was rolled back: ${String(error)}`);
    }
    if (journalPath) writeJsonAtomic(journalPath, { result_state: 'completed', status: 'renamed', originals: [] } as unknown as JsonValue);
    for (const [filePath] of entries) revisions[filePath] = contentRevision(filePath); return revisions;
  } finally { for (const tempPath of tempFiles.values()) if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); fs.rmdirSync(lockPath); }
}

export const resolveLocalRef = resolver.resolveLocalRef;
export const instancePointerToSchemaPointer = resolver.instancePointerToSchemaPointer;
export const instancePointerOverlaps = resolver.instancePointerOverlaps;
