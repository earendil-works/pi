// A source checkout's session workers as a release runs them: once the server listens, it bundles the worker's entry
// and the code-mode worker's with the release's options (`bundleOptions`), and its workers start from the bundle from
// then on (before, and when the build fails, from their sources). From sources a worker loads about 670 files
// (measured: importing them took about 166 ms against about 54 ms for the bundle's, a cold switch about 465 ms against
// 310 ms, a worker's private memory 63-71 MB against 41-47 MB). The bundle goes into a folder of the server process's
// own, `<p4>/.worker-bundles/<pid>/` (the depth of `dist/`: what its code resolves beside itself, `node_modules` among
// it, resolves as from a release's), so two servers of one checkout never write each other's; a folder whose process
// is gone is removed at the next bundling. Base code changes only with a restart, which bundles again.

import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { awaitWithContext, type Context } from "@earendil-works/chord/context";
import { esbuildBuild } from "@earendil-works/chord/plugins";
import { bundleOptions } from "./bundle-options.ts";
import { BUILT_FLAG, WORKER_V8_FLAGS } from "./install.ts";

/** How a session's worker process starts: its entry module and Node flags. */
export type WorkerStart = { readonly entry: string; readonly execArgv: readonly string[] };

/**
 * Bundles the session worker of the checkout whose p4 directory is `root` into this process's folder and answers how a
 * worker starts from it; rejects with esbuild's failure.
 */
export async function bundleWorker(root: string, context: Context): Promise<WorkerStart> {
	const bundles = join(root, ".worker-bundles");
	await removeGone(bundles);
	const dir = join(bundles, String(process.pid));
	await rm(dir, { recursive: true, force: true });
	await mkdir(dir, { recursive: true });
	const options = bundleOptions(dir);
	await awaitWithContext(
		Promise.all([
			esbuildBuild({ ...options, entryPoints: { worker: join(root, "src", "worker.ts") } }),
			esbuildBuild({ ...options, entryPoints: { "codemode-worker": join(root, "src", "codemode-worker.ts") } }),
		]),
		context,
	);
	// As a release's worker starts (the workspace packages are in the bundle: no `source` condition).
	return { entry: join(dir, "worker.js"), execArgv: [BUILT_FLAG, ...WORKER_V8_FLAGS] };
}

/** Removes the bundles in `bundles` of server processes that are gone (each folder is named by its process's id). */
async function removeGone(bundles: string): Promise<void> {
	const names = await readdir(bundles).catch(() => []);
	await Promise.all(
		names
			.filter((name) => !alive(Number(name)))
			.map((name) => rm(join(bundles, name), { recursive: true, force: true })),
	);
}

/** Whether process `pid` lives (a folder named by no number is no process's). */
function alive(pid: number): boolean {
	if (!Number.isSafeInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		// Another user's process lives too.
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}
