// The probe on a session's worker (see `contract.ts`): a plugin under test of the end-to-end tests (`testServer`'s
// `plugins`), of a root of its own, so it reaches Pi Roam only through its API, as a third party's plugin does.

import { execFile, spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { getCompileCacheDir } from "node:module";
import { join } from "node:path";
import { constants, type NodeGCPerformanceDetail, type PerformanceEntry, PerformanceObserver } from "node:perf_hooks";
import { promisify } from "node:util";
import { constant, contribute, defineFacet, sleep, until, type Writable } from "@earendil-works/pi-roam/v1";
import {
	CodemodeSandbox,
	createModels,
	loadProvider,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { Probe } from "./contract.ts";
import { bedrockPayload, oauthAsks } from "./late-loads.ts";
import { probePlugin } from "./plugin.ts";

export default defineFacet((host) => {
	let busy: Writable<number> | undefined;
	contribute(host, probePlugin.id("busy"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		busy = self.writable(0);
		self.contribute(WorkerBusy, busy);
		// Tell the test when only WorkerBusy kept this process alive past the idle time. An arriving hold
		// or call changes activity's snapshot, so start counting again if it wasn't quiet throughout.
		self.on(busy, async ({ value }, ctx) => {
			if (value === 0) return;
			const { host, idleMs, dir } = runtime.value;
			for (;;) {
				const quiet = await until(host.activity, (a) => a.references + a.calls + a.jobs + a.lingering === 0, ctx);
				await sleep(2 * idleMs, ctx);
				if (host.activity.value === quiet) break;
			}
			await writeFile(join(dir, `busy-${process.pid}`), "");
		});
	});
	// Whoever reaches the worker passed the route's admission (`SessionAccess`): the probe admits every caller.
	host.serve(Probe, (_params, _principal, self) => {
		const runtime = self.registry(WorkerRuntime);
		return {
			pid: constant(process.pid),
			busy: async (count) => {
				busy?.set(count);
				return null;
			},
			crash: async () => {
				setImmediate(() => process.exit(1));
				return null;
			},
			unlink: async () => {
				// After this call returned: its answer may or may not reach the server before the channel closes.
				setImmediate(() => process.disconnect());
				return null;
			},
			vanish: async () => {
				// The worker's IPC channel is its descriptor 3, passed on to the orphan, so it stays open after the exit.
				const orphan = spawn("sleep", ["60"], { detached: true, stdio: ["ignore", "ignore", "ignore", 3] });
				orphan.unref();
				setImmediate(() => process.exit(1));
				return orphan.pid ?? -1;
			},
			outbox: async (on, ctx) => {
				await runtime.value.store.setOutbox(on, ctx);
				return null;
			},
			collectsAfterImage: async () => {
				const forced = Promise.withResolvers<boolean>();
				const observer = new PerformanceObserver((list) => {
					if (list.getEntries().some(isForcedFullCollection)) forced.resolve(true);
				});
				observer.observe({ entryTypes: ["gc"] });
				const timeout = setTimeout(() => forced.resolve(false), 10_000);
				try {
					const prepared = await runtime.value.images.prepare(TWO_GREY_PIXELS, "image/png", ONE_PIXEL);
					const { width, height } = prepared?.resized?.to ?? { width: 0, height: 0 };
					return { width, height, collected: await forced.promise };
				} finally {
					clearTimeout(timeout);
					observer.disconnect();
				}
			},
			script: async ({ code }) => {
				const { worker } = runtime.value.codemode;
				const sandbox = new CodemodeSandbox(worker === undefined ? {} : { workerUrl: worker });
				const result = await sandbox.execute(code, { timeoutMs: 30_000 });
				return result.ok ? { ok: true, text: String(result.value) } : { ok: false, text: result.error.message };
			},
			compileCache: async () => {
				const print = 'process.stdout.write(process.env.NODE_COMPILE_CACHE ?? "")';
				const { stdout } = await promisify(execFile)(process.execPath, ["-e", print]);
				const scripts = decodeURIComponent(runtime.value.codemode.worker?.href ?? "");
				return { worker: getCompileCacheDir() ?? "", command: stdout, scripts };
			},
			lateLoads: async () => ({
				oauth: await oauthAsks(await loadProvider("anthropic")),
				bedrock: await bedrockPayload(await loadProvider("amazon-bedrock"), createModels()),
			}),
		};
	});
});

/** A 2x1 grey PNG, which `ONE_PIXEL` makes the processor decode, fit and encode. */
const TWO_GREY_PIXELS = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAAAAADRSSBWAAAAC0lEQVR4nGNoaAAAAYMBARg1IhUAAAAASUVORK5CYII=",
	"base64",
);

/** Limits of one pixel. */
const ONE_PIXEL = { maxWidth: 1, maxHeight: 1, maxBytes: 4_500_000 };

/** Whether `entry` (a `gc` entry) is a full collection that `gc()` forced, not one V8 chose. */
function isForcedFullCollection(entry: PerformanceEntry): boolean {
	// A `gc` entry carries its detail; Node's types leave it off `PerformanceEntry`.
	const { kind, flags } = (entry as PerformanceEntry & { readonly detail: NodeGCPerformanceDetail }).detail;
	return kind === constants.NODE_PERFORMANCE_GC_MAJOR && (flags & constants.NODE_PERFORMANCE_GC_FLAGS_FORCED) !== 0;
}
