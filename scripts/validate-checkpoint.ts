import Ajv2020 from 'ajv/dist/2020';
import type { AnySchema } from 'ajv';
import fs from 'node:fs';
import path from 'node:path';
import artifactCheckpointSchema from '../.hive/schemas/checkpoint.schema.json';
import contextCheckpointSchema from '../.hive/schemas/context-checkpoint.schema.json';

export type CheckpointKind = 'artifact' | 'context';

export interface ValidateCheckpointOptions {
  checkpointPath: string;
  workspace: string;
  scope: string;
  runId: string;
  kind: CheckpointKind;
}

export class CheckpointValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CheckpointValidationError';
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

function withFilesystemError<T>(label: string, operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (isNodeError(error)) {
      throw new CheckpointValidationError(`${label}: ${error.message}`);
    }
    throw error;
  }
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
  return relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative));
}

function resolveDirectory(directory: string, label: string): string {
  const resolved = withFilesystemError(
    `Cannot resolve ${label}`,
    () => fs.realpathSync(directory),
  );
  const stat = withFilesystemError(
    `Cannot inspect ${label}`,
    () => fs.statSync(resolved),
  );
  if (!stat.isDirectory()) {
    throw new CheckpointValidationError(`${label} is not a directory`);
  }
  return resolved;
}

function readJson(filePath: string, label: string): unknown {
  const content = withFilesystemError(
    `Cannot read ${label}`,
    () => fs.readFileSync(filePath, 'utf8'),
  );
  try {
    return JSON.parse(content) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new CheckpointValidationError(`${label} is not valid JSON: ${error.message}`);
    }
    throw error;
  }
}

export function validateCheckpoint(options: ValidateCheckpointOptions): void {
  const { checkpointPath, workspace, scope, runId, kind } = options;
  if (kind !== 'artifact' && kind !== 'context') {
    throw new CheckpointValidationError(`Unsupported checkpoint kind: ${kind}`);
  }
  if (!safeSegment(scope)) {
    throw new CheckpointValidationError('Scope must be a safe single path segment');
  }
  if (!safeSegment(runId)) {
    throw new CheckpointValidationError('Run ID must be a safe single path segment');
  }
  if (!checkpointPath || checkpointPath.split(/[\\/]/u).includes('..')) {
    throw new CheckpointValidationError('Checkpoint path must not be empty or contain traversal');
  }

  const workspaceRoot = resolveDirectory(workspace, 'workspace');
  const tempRoot = resolveDirectory(path.join(workspaceRoot, '~temp'), '~temp root');
  if (!isWithin(workspaceRoot, tempRoot)) {
    throw new CheckpointValidationError('~temp root is outside the workspace');
  }

  const expectedScopeDirectory = path.join(tempRoot, scope);
  const scopeDirectory = resolveDirectory(expectedScopeDirectory, 'user scope');
  if (!isWithin(tempRoot, scopeDirectory) || scopeDirectory !== expectedScopeDirectory) {
    throw new CheckpointValidationError('User scope path does not resolve to the requested scope');
  }

  const expectedRunDirectory = path.join(scopeDirectory, runId);
  const runDirectory = resolveDirectory(expectedRunDirectory, 'run directory');
  if (!isWithin(scopeDirectory, runDirectory) || runDirectory !== expectedRunDirectory) {
    throw new CheckpointValidationError('Run path does not resolve to the requested run ID');
  }

  const requestedCheckpoint = path.isAbsolute(checkpointPath)
    ? checkpointPath
    : path.resolve(workspaceRoot, checkpointPath);
  const resolvedCheckpoint = withFilesystemError(
    'Cannot resolve checkpoint file',
    () => fs.realpathSync(requestedCheckpoint),
  );
  const checkpointStat = withFilesystemError(
    'Cannot inspect checkpoint file',
    () => fs.statSync(resolvedCheckpoint),
  );
  if (!checkpointStat.isFile()) {
    throw new CheckpointValidationError('Checkpoint path is not a file');
  }
  if (!isWithin(runDirectory, resolvedCheckpoint)) {
    throw new CheckpointValidationError('Checkpoint file is outside the expected run directory');
  }

  const schema = (
    kind === 'artifact' ? artifactCheckpointSchema : contextCheckpointSchema
  ) as AnySchema;
  const checkpoint = readJson(resolvedCheckpoint, 'checkpoint');
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  let validate: ReturnType<typeof ajv.compile>;
  try {
    validate = ajv.compile(schema);
  } catch (error) {
    if (error instanceof Error) {
      throw new CheckpointValidationError(`Checkpoint schema is invalid: ${error.message}`);
    }
    throw error;
  }

  if (!validate(checkpoint)) {
    const details = validate.errors
      ?.map(error => `${error.instancePath || '/'} ${error.message ?? 'is invalid'}`)
      .join('; ');
    throw new CheckpointValidationError(`Checkpoint does not match its schema: ${details}`);
  }

  if (typeof checkpoint !== 'object' || checkpoint === null || Array.isArray(checkpoint)) {
    throw new CheckpointValidationError('Checkpoint must be an object');
  }
  const identity = checkpoint as Record<string, unknown>;
  if (identity.user_scope !== scope) {
    throw new CheckpointValidationError('Checkpoint user_scope does not match expected scope');
  }
  if (identity.run_id !== runId) {
    throw new CheckpointValidationError('Checkpoint run_id does not match expected run ID');
  }
}

interface ParsedArguments {
  checkpointPath: string;
  scope: string;
  runId: string;
  kind: CheckpointKind;
  workspace: string;
}

function parseArguments(args: string[]): ParsedArguments {
  const values: Record<string, string> = {};
  const positional: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--scope' || argument === '--run-id' ||
        argument === '--kind' || argument === '--workspace') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) {
        throw new CheckpointValidationError(`Missing value for ${argument}`);
      }
      values[argument] = value;
      index++;
    } else if (argument.startsWith('-')) {
      throw new CheckpointValidationError(`Unknown option: ${argument}`);
    } else {
      positional.push(argument);
    }
  }

  const kind = values['--kind'];
  if (positional.length !== 1 || !values['--scope'] || !values['--run-id'] ||
      (kind !== 'artifact' && kind !== 'context')) {
    throw new CheckpointValidationError(
      'Usage: validate-checkpoint <checkpoint> --scope <scope> --run-id <id> --kind <artifact|context> [--workspace <path>]',
    );
  }

  return {
    checkpointPath: positional[0],
    scope: values['--scope'],
    runId: values['--run-id'],
    kind,
    workspace: values['--workspace'] ?? process.cwd(),
  };
}

function main(args: string[]): number {
  try {
    validateCheckpoint(parseArguments(args));
    console.log('Checkpoint is valid for the requested scope and run.');
    return 0;
  } catch (error) {
    if (error instanceof CheckpointValidationError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
