"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// scripts/write-context-json.ts
var write_context_json_exports = {};
__export(write_context_json_exports, {
  ContextJsonError: () => ContextJsonError,
  writeContextJson: () => writeContextJson
});
module.exports = __toCommonJS(write_context_json_exports);
var import_node_fs = __toESM(require("node:fs"));
var import_node_path = __toESM(require("node:path"));
var ContextJsonError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "ContextJsonError";
  }
};
function isNodeError(error) {
  return error instanceof Error && "code" in error;
}
function fail(label, error) {
  if (isNodeError(error)) throw new ContextJsonError(`${label}: ${error.message}`);
  throw error;
}
function safeSegment(value) {
  return value.length > 0 && value !== "." && value !== ".." && !/[\\/\\\\\0]/u.test(value) && !/[\u0000-\u001f\u007f]/u.test(value);
}
function isWithin(parent, candidate) {
  const relative = import_node_path.default.relative(parent, candidate);
  return relative === "" || relative !== ".." && !relative.startsWith(`..${import_node_path.default.sep}`) && !import_node_path.default.isAbsolute(relative);
}
function resolveDirectory(directory, label) {
  let resolved;
  try {
    resolved = import_node_fs.default.realpathSync(directory);
  } catch (error) {
    fail(`Cannot resolve ${label}`, error);
  }
  let stat;
  try {
    stat = import_node_fs.default.statSync(resolved);
  } catch (error) {
    fail(`Cannot inspect ${label}`, error);
  }
  if (!stat.isDirectory()) throw new ContextJsonError(`${label} is not a directory`);
  return resolved;
}
function ensureSafeDir(target, parent, label) {
  if (import_node_fs.default.existsSync(target)) {
    const real2 = resolveDirectory(target, label);
    if (!isWithin(parent, real2)) throw new ContextJsonError(`${label} is outside the expected boundary`);
    return real2;
  }
  const parentReal = resolveDirectory(parent, `parent of ${label}`);
  const created = import_node_path.default.join(parentReal, import_node_path.default.basename(target));
  try {
    import_node_fs.default.mkdirSync(created, { mode: 448 });
  } catch (error) {
    fail(`Cannot create ${label}`, error);
  }
  const real = resolveDirectory(created, label);
  if (!isWithin(parentReal, real)) throw new ContextJsonError(`${label} is outside the expected boundary`);
  return real;
}
function readJson(filePath) {
  try {
    return JSON.parse(import_node_fs.default.readFileSync(filePath, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) throw new ContextJsonError(`context.json is not valid JSON: ${error.message}`);
    fail("Cannot read context.json", error);
  }
}
function asLog(value, scope, runId) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ContextJsonError("context.json must be a JSON object");
  }
  const record = value;
  if (record.version !== 1) throw new ContextJsonError("context.json version must be 1");
  if (record.run_id !== runId) throw new ContextJsonError("context.json run_id does not match expected run ID");
  if (record.user_scope !== scope) throw new ContextJsonError("context.json user_scope does not match expected scope");
  if (!Array.isArray(record.entries)) throw new ContextJsonError("context.json entries must be an array");
  return record;
}
function writeContextJson(options) {
  const { workspace, scope, runId } = options;
  const userText = options.userText;
  const rewrittenText = options.rewrittenText;
  if (!safeSegment(scope)) throw new ContextJsonError("Scope must be a safe single path segment");
  if (!safeSegment(runId)) throw new ContextJsonError("Run ID must be a safe single path segment");
  if (typeof userText !== "string" || userText.trim().length === 0) throw new ContextJsonError("user text must be a non-empty string");
  if (typeof rewrittenText !== "string" || rewrittenText.trim().length === 0) throw new ContextJsonError("rewritten text must be a non-empty string");
  const workspaceRoot = resolveDirectory(workspace, "workspace");
  const tempRoot = ensureSafeDir(import_node_path.default.join(workspaceRoot, "~temp"), workspaceRoot, "~temp root");
  if (!isWithin(workspaceRoot, tempRoot)) throw new ContextJsonError("~temp root is outside the workspace");
  const scopeDir = ensureSafeDir(import_node_path.default.join(tempRoot, scope), tempRoot, "user scope");
  const runDir = ensureSafeDir(import_node_path.default.join(scopeDir, runId), scopeDir, "run directory");
  const target = import_node_path.default.join(runDir, "context.json");
  let log = { version: 1, run_id: runId, user_scope: scope, entries: [] };
  if (import_node_fs.default.existsSync(target)) {
    const real = (() => {
      try {
        return import_node_fs.default.realpathSync(target);
      } catch (error) {
        fail("Cannot resolve context.json", error);
      }
    })();
    let stat;
    try {
      stat = import_node_fs.default.statSync(real);
    } catch (error) {
      fail("Cannot inspect context.json", error);
    }
    if (!stat.isFile()) throw new ContextJsonError("context.json path is not a file");
    if (!isWithin(runDir, real)) throw new ContextJsonError("context.json is outside the expected run directory");
    log = asLog(readJson(real), scope, runId);
  }
  const entry = {
    at: options.at || (/* @__PURE__ */ new Date()).toISOString(),
    phase: options.phase?.trim() || null,
    source: options.source?.trim() || "user_prompt",
    user_text: userText,
    rewritten_text: rewrittenText
  };
  const next = { ...log, entries: [...log.entries, entry] };
  const tmp = import_node_path.default.join(runDir, `.context.json.tmp-${process.pid}-${Date.now()}`);
  const payload = JSON.stringify(next, null, 2) + "\n";
  try {
    import_node_fs.default.writeFileSync(tmp, payload, { mode: 384 });
    import_node_fs.default.renameSync(tmp, target);
  } catch (error) {
    try {
      import_node_fs.default.unlinkSync(tmp);
    } catch {
    }
    fail("Cannot write context.json", error);
  }
  return target;
}
function readTextArg(value, flag) {
  if (value.startsWith("@")) {
    const file = value.slice(1);
    try {
      return import_node_fs.default.readFileSync(file, "utf8");
    } catch (error) {
      fail(`Cannot read ${flag} file`, error);
    }
  }
  return value;
}
function parseArguments(args) {
  const values = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const flags = ["--workspace", "--scope", "--run-id", "--phase", "--source", "--user-text", "--rewritten-text", "--user-text-file", "--rewritten-text-file", "--at"];
    if (flags.includes(arg)) {
      const v = args[i + 1];
      if (!v || v.startsWith("--")) throw new ContextJsonError(`Missing value for ${arg}`);
      values[arg] = v;
      i++;
    } else if (arg.startsWith("-")) {
      throw new ContextJsonError(`Unknown option: ${arg}`);
    } else {
      throw new ContextJsonError(`Unexpected argument: ${arg}`);
    }
  }
  const scope = values["--scope"];
  const runId = values["--run-id"];
  const userText = values["--user-text-file"] ? readTextArg("@" + values["--user-text-file"], "--user-text-file") : values["--user-text"];
  const rewrittenText = values["--rewritten-text-file"] ? readTextArg("@" + values["--rewritten-text-file"], "--rewritten-text-file") : values["--rewritten-text"];
  if (!scope || !runId || !userText || !rewrittenText) {
    throw new ContextJsonError("Usage: write-context-json --scope <scope> --run-id <id> (--user-text <text>|--user-text-file <path>) (--rewritten-text <text>|--rewritten-text-file <path>) [--workspace <path>] [--phase <id>] [--source <name>] [--at <iso>]");
  }
  return { workspace: values["--workspace"] || process.cwd(), scope, runId, phase: values["--phase"], source: values["--source"], userText, rewrittenText, at: values["--at"] };
}
function main(args) {
  try {
    const file = writeContextJson(parseArguments(args));
    console.log(file);
    return 0;
  } catch (error) {
    if (error instanceof ContextJsonError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ContextJsonError,
  writeContextJson
});
