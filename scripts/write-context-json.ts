import fs from 'node:fs';
import path from 'node:path';

export type WriteContextJsonOptions = {
  workspace: string;
  scope: string;
  runId: string;
  phase?: string;
  source?: string;
  userText: string;
  rewrittenText: string;
  at?: string;
};

export type ContextLogEntry = {
  at: string;
  phase: string | null;
  source: string;
  user_text: string;
  rewritten_text: string;
};

export type ContextLog = {
  version: 1;
  run_id: string;
  user_scope: string;
  entries: ContextLogEntry[];
};

export class ContextJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContextJsonError';
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

function fail(label: string, error: unknown): never {
  if (isNodeError(error)) throw new ContextJsonError(`${label}: ${error.message}`);
  throw error;
}

function safeSegment(value: string): boolean {
  return value.length > 0 &&
    value !== '.' &&
    value !== '..' &&
    !/[\\/\\\\\0]/u.test(value) &&
    !/[\u0000-\u001f\u007f]/u.test(value);
}

function isWithin(parent: string, candidate: string): boolean {
  const relative = path.relative(parent, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function resolveDirectory(directory: string, label: string): string {
  let resolved: string;
  try { resolved = fs.realpathSync(directory); } catch (error) { fail(`Cannot resolve ${label}`, error); }
  let stat: fs.Stats;
  try { stat = fs.statSync(resolved); } catch (error) { fail(`Cannot inspect ${label}`, error); }
  if (!stat.isDirectory()) throw new ContextJsonError(`${label} is not a directory`);
  return resolved;
}

function ensureSafeDir(target: string, parent: string, label: string): string {
  if (fs.existsSync(target)) {
    const real = resolveDirectory(target, label);
    if (!isWithin(parent, real)) throw new ContextJsonError(`${label} is outside the expected boundary`);
    return real;
  }
  const parentReal = resolveDirectory(parent, `parent of ${label}`);
  const created = path.join(parentReal, path.basename(target));
  try { fs.mkdirSync(created, { mode: 0o700 }); } catch (error) { fail(`Cannot create ${label}`, error); }
  const real = resolveDirectory(created, label);
  if (!isWithin(parentReal, real)) throw new ContextJsonError(`${label} is outside the expected boundary`);
  return real;
}

function readJson(filePath: string): unknown {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown; } catch (error) {
    if (error instanceof SyntaxError) throw new ContextJsonError(`context.json is not valid JSON: ${error.message}`);
    fail('Cannot read context.json', error);
  }
}

function asLog(value: unknown, scope: string, runId: string): ContextLog {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ContextJsonError('context.json must be a JSON object');
  }
  const record = value as Record<string, unknown>;
  if (record.version !== 1) throw new ContextJsonError('context.json version must be 1');
  if (record.run_id !== runId) throw new ContextJsonError('context.json run_id does not match expected run ID');
  if (record.user_scope !== scope) throw new ContextJsonError('context.json user_scope does not match expected scope');
  if (!Array.isArray(record.entries)) throw new ContextJsonError('context.json entries must be an array');
  return record as unknown as ContextLog;
}

export function writeContextJson(options: WriteContextJsonOptions): string {
  const { workspace, scope, runId } = options;
  const userText = options.userText;
  const rewrittenText = options.rewrittenText;
  if (!safeSegment(scope)) throw new ContextJsonError('Scope must be a safe single path segment');
  if (!safeSegment(runId)) throw new ContextJsonError('Run ID must be a safe single path segment');
  if (typeof userText !== 'string' || userText.trim().length === 0) throw new ContextJsonError('user text must be a non-empty string');
  if (typeof rewrittenText !== 'string' || rewrittenText.trim().length === 0) throw new ContextJsonError('rewritten text must be a non-empty string');

  const workspaceRoot = resolveDirectory(workspace, 'workspace');
  const tempRoot = ensureSafeDir(path.join(workspaceRoot, '~temp'), workspaceRoot, '~temp root');
  if (!isWithin(workspaceRoot, tempRoot)) throw new ContextJsonError('~temp root is outside the workspace');
  const scopeDir = ensureSafeDir(path.join(tempRoot, scope), tempRoot, 'user scope');
  const runDir = ensureSafeDir(path.join(scopeDir, runId), scopeDir, 'run directory');
  const target = path.join(runDir, 'context.json');

  let log: ContextLog = { version: 1, run_id: runId, user_scope: scope, entries: [] };
  if (fs.existsSync(target)) {
    const real = (() => { try { return fs.realpathSync(target); } catch (error) { fail('Cannot resolve context.json', error); } })();
    let stat: fs.Stats;
    try { stat = fs.statSync(real); } catch (error) { fail('Cannot inspect context.json', error); }
    if (!stat.isFile()) throw new ContextJsonError('context.json path is not a file');
    if (!isWithin(runDir, real)) throw new ContextJsonError('context.json is outside the expected run directory');
    log = asLog(readJson(real), scope, runId);
  }

  const entry: ContextLogEntry = {
    at: options.at || new Date().toISOString(),
    phase: options.phase?.trim() || null,
    source: options.source?.trim() || 'user_prompt',
    user_text: userText,
    rewritten_text: rewrittenText,
  };
  const next: ContextLog = { ...log, entries: [...log.entries, entry] };
  const tmp = path.join(runDir, `.context.json.tmp-${process.pid}-${Date.now()}`);
  const payload = JSON.stringify(next, null, 2) + '\n';
  try {
    fs.writeFileSync(tmp, payload, { mode: 0o600 });
    fs.renameSync(tmp, target);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    fail('Cannot write context.json', error);
  }
  return target;
}

type Parsed = { workspace: string; scope: string; runId: string; phase?: string; source?: string; userText: string; rewrittenText: string; at?: string };

function readTextArg(value: string, flag: string): string {
  if (value.startsWith('@')) {
    const file = value.slice(1);
    try { return fs.readFileSync(file, 'utf8'); } catch (error) { fail(`Cannot read ${flag} file`, error); }
  }
  return value;
}

function parseArguments(args: string[]): Parsed {
  const values: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const flags = ['--workspace', '--scope', '--run-id', '--phase', '--source', '--user-text', '--rewritten-text', '--user-text-file', '--rewritten-text-file', '--at'];
    if (flags.includes(arg)) {
      const v = args[i + 1];
      if (!v || v.startsWith('--')) throw new ContextJsonError(`Missing value for ${arg}`);
      values[arg] = v;
      i++;
    } else if (arg.startsWith('-')) {
      throw new ContextJsonError(`Unknown option: ${arg}`);
    } else {
      throw new ContextJsonError(`Unexpected argument: ${arg}`);
    }
  }
  const scope = values['--scope'];
  const runId = values['--run-id'];
  const userText = values['--user-text-file'] ? readTextArg('@' + values['--user-text-file'], '--user-text-file') : values['--user-text'];
  const rewrittenText = values['--rewritten-text-file'] ? readTextArg('@' + values['--rewritten-text-file'], '--rewritten-text-file') : values['--rewritten-text'];
  if (!scope || !runId || !userText || !rewrittenText) {
    throw new ContextJsonError('Usage: write-context-json --scope <scope> --run-id <id> (--user-text <text>|--user-text-file <path>) (--rewritten-text <text>|--rewritten-text-file <path>) [--workspace <path>] [--phase <id>] [--source <name>] [--at <iso>]');
  }
  return { workspace: values['--workspace'] || process.cwd(), scope, runId, phase: values['--phase'], source: values['--source'], userText, rewrittenText, at: values['--at'] };
}

function main(args: string[]): number {
  try {
    const file = writeContextJson(parseArguments(args));
    console.log(file);
    return 0;
  } catch (error) {
    if (error instanceof ContextJsonError) { console.error(error.message); return 1; }
    throw error;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
