// The session's code mode (target §6): Durable's `codemode` extension, its scripts run by pi-codemode's worker
// sandbox, a worker thread with a QuickJS VM of its own per script (as p2's), so a computing script never blocks the
// session worker's thread and Stop ends it at once. The sandbox is made at the first script and never closed: its only
// threads are its scripts', each ending with its script, and Durable's close joins every invocation.

import {
	CodemodeSandbox,
	type CodemodeSandboxBase,
	createCodemodeExtension,
	type Extension,
	type WorkerRuntime,
} from "@earendil-works/p4/v1/worker";

/**
 * The heap cap of each script's VM: past it the script fails with `InternalError: out of memory`, the worker stays.
 * Fixed: it is part of the VM's fingerprint, which Durable records when a script starts, so a changed cap makes every
 * script a restart interrupted end with "the sandbox changed" instead of resuming. 64 MiB, not p2's 256 MiB, which is
 * almost five times a session worker's budget.
 */
export const CODEMODE_HEAP_BYTES = 64 * 1024 * 1024;

/**
 * p4's sandbox: a worker thread per script, started from where `codemode` says (`WorkerRuntime.codemode`), each VM
 * within `CODEMODE_HEAP_BYTES`.
 */
export function workerSandbox({ worker }: WorkerRuntime["codemode"]): CodemodeSandbox {
	return new CodemodeSandbox({
		memoryLimitBytes: CODEMODE_HEAP_BYTES,
		...(worker === undefined ? {} : { workerUrl: worker }),
	});
}

/**
 * The harness's code mode, the extension it installs first: Durable's, without `models.*` (models come only through
 * the session's logins), its sandbox made by `make` at the first script.
 */
export function sessionCodemode(make: () => CodemodeSandboxBase): Extension {
	let sandbox: CodemodeSandboxBase | undefined;
	// Durable reads `sandbox` at each script: a session that never runs one makes nothing and loads no wasm.
	return createCodemodeExtension({
		models: false,
		get sandbox() {
			sandbox ??= make();
			return sandbox;
		},
	});
}
