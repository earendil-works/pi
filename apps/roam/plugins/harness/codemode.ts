// The session's code mode (target §6): Durable's `codemode` extension, its scripts run by pi-codemode's worker sandbox.
// Each script gets a worker thread with a QuickJS VM of its own, so a computing script never blocks the session
// worker's thread and Stop ends it at once. The sandbox is made at the first script and never closed: its only threads
// are its scripts', each ending with its script, and Durable's close joins every invocation.

import { getCompileCacheDir } from "node:module";
// machine-paths: this worker's own cache folder, on the server's machine.
import { dirname } from "node:path";
import {
	CodemodeSandbox,
	type CodemodeSandboxBase,
	createCodemodeExtension,
	type Extension,
	type WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";

/**
 * The heap cap of each script's VM: past it the script fails with `InternalError: out of memory`, the worker stays.
 * Fixed: it is part of the VM's fingerprint, which Durable records when a script starts, so a changed cap makes every
 * script a restart interrupted end with "the sandbox changed" instead of resuming. 64 MiB: 256 MiB would be almost
 * five times a session worker's budget.
 */
export const CODEMODE_HEAP_BYTES = 64 * 1024 * 1024;

/**
 * Pi Roam's sandbox: a worker thread per script, started from where `codemode` says (`WorkerRuntime.codemode`), each VM
 * within `CODEMODE_HEAP_BYTES`.
 */
export function workerSandbox({ worker }: WorkerRuntime["codemode"]): CodemodeSandbox {
	return new CodemodeSandbox({
		memoryLimitBytes: CODEMODE_HEAP_BYTES,
		...withCompileCache(),
		...(worker === undefined ? {} : { workerUrl: worker }),
	});
}

/**
 * The worker's compile cache for its script threads too, which find it by `NODE_COMPILE_CACHE` alone: a script takes
 * about 20 ms with it, 40 without. The worker took the variable out of its environment, which every command it runs
 * inherits (`src/worker.ts`), so it is there only while a thread is made, which copies the environment at once.
 */
function withCompileCache(): ConstructorParameters<typeof CodemodeSandbox>[0] {
	const folder = getCompileCacheDir();
	if (folder === undefined || process.env.NODE_COMPILE_CACHE !== undefined) return {};
	const hide = () => void delete process.env.NODE_COMPILE_CACHE;
	return {
		acquireWorker: () => {
			// Node keeps each of its versions a folder in the one the variable names.
			process.env.NODE_COMPILE_CACHE = dirname(folder);
			return hide;
		},
		onWorkerStarted: hide,
	};
}

/**
 * The harness's code mode, the extension it installs first: Durable's, without `models.*` (models come only through
 * the session's logins), its sandbox made by `make` at the first script, a script's default output budget
 * `maxOutputTokens` now (the code mode thing in effect's; `undefined`: Durable's).
 */
export function sessionCodemode(make: () => CodemodeSandboxBase, maxOutputTokens: () => number | undefined): Extension {
	let sandbox: CodemodeSandboxBase | undefined;
	// Durable reads `sandbox` and `maxOutputTokens` at each script: a session that never runs one makes nothing and loads
	// no wasm, and a budget changed applies from the next script.
	return createCodemodeExtension({
		models: false,
		get sandbox() {
			sandbox ??= make();
			return sandbox;
		},
		get maxOutputTokens() {
			return maxOutputTokens();
		},
	});
}
