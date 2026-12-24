// What a test server can reuse because a test edits copies, never the checkout. The guard belongs to the job,
// not a case: a watch per server would walk the same tree again at every start.

import { lstatSync, readdirSync, watch, writeSync } from "node:fs";
import { resolve, sep } from "node:path";
import { INSTALLED, PLUGINS, ROOT } from "../../../install.ts";
import type { TestServerOptions } from "./test-server.ts";

/** The default built-ins and only test plugins from this checkout, no copies. */
export function checkoutPlugins({ plugins = [], shipped = [], builtIn }: TestServerOptions): boolean {
	return (
		builtIn === undefined && shipped.length === 0 && plugins.every((dir) => resolve(dir).startsWith(`${ROOT}${sep}`))
	);
}

let guarded: boolean | undefined;

/** The one root Chord may list once and leave unwatched, if this job guards it against edits instead. */
export function fixedBuiltIns(options: TestServerOptions): string | undefined {
	if (
		INSTALLED ||
		process.env.PI_ROAM_TEST_JOB === undefined ||
		options.dataDir !== undefined ||
		options.bases === "recorded" ||
		!checkoutPlugins(options)
	)
		return undefined;
	guarded ??= guardBuiltIns(PLUGINS);
	return guarded ? PLUGINS : undefined;
}

/** Guard a checkout's built-ins for this process. A link can change outside the tree: keep live watches then. */
export function guardBuiltIns(root: string): boolean {
	if (
		lstatSync(root).isSymbolicLink() ||
		readdirSync(root, { recursive: true, withFileTypes: true }).some((entry) => entry.isSymbolicLink())
	)
		return false;
	watch(root, { recursive: true, persistent: false }, (_event, file) => {
		// A later case may be waiting for this edit, with no watcher to deliver it. Fail the job, not the
		// (possibly finished) case that installed the guard. The runner owns its processes and temporary files.
		writeSync(
			2,
			`testServer: checkout changed at ${file === null ? root : resolve(root, file)}; edit a copy with shipped or builtIn and rerun.\n`,
		);
		process.exit(1);
	});
	return true;
}
