// Fixture worker (slice 10): `workerMain` with a host at its address, the shipped plugins, and a core facet serving
// `Control` (crash, fatal, block, unlink, busy, local calls) and `Busy` (the app's keep-alive counts). Its start data picks a
// behaviour for the tests: exit or throw before connecting, never connect, connect late or when the test lets it, drop
// its channel before connecting or after its load, reloads that reject, a slow, gated or endless load, no load or a
// failed one it goes on after, slow closers that log their order to a file, a closer importing a lazy module, a report
// to the server during its startup, a process that keeps its IPC channel open after its exit.

import { spawn } from "node:child_process";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT } from "../../../../src/context/index.ts";
import { int, local, map, method } from "../../../../src/contracts/index.ts";
import { defineDocument } from "../../../../src/documents/index.ts";
import { createHost, defineFacet } from "../../../../src/host/index.ts";
import * as chord from "../../../../src/index.ts";
import type { Link } from "../../../../src/link/index.ts";
import { PluginError } from "../../../../src/node/plugins/runtime.ts";
import { workerMain } from "../../../../src/node/workers/index.ts";
import { Control, Reports, type WorkerBehaviour } from "./control.ts";

// Every IPC message this process sends, counted (a local call must send none).
let sent = 0;
const send = process.send!.bind(process) as (...args: unknown[]) => boolean;
process.send = ((...args: unknown[]) => {
	sent++;
	return send(...args);
}) as typeof process.send;

const Busy = local("test.busy", { version: 1, params: {}, members: { counts: map(int()), set: method(int()) } });
const Echo = local("test.echo", { version: 1, params: {}, members: { echo: method(int(), int()) } });
const Counts = defineDocument("counts", { schema: map(int()), version: 1, initial: () => ({ tasks: 0 }) });

/** The worker's host, set once made: a timer reaches its objects through it. */
let host: ReturnType<typeof createHost>;

/** The worker's link to the server, set once connected: `unlink` closes it. */
let parentLink: Link;

/** The server's `Reports`, held from its first use on: a report goes out in the turn that sends it. */
let held: ReturnType<typeof holdReports> | undefined;

const holdReports = () => host.get(Reports, {}, BACKGROUND_CONTEXT);

/** The held `Reports`; its answers are the server's to give or not (the worker may be gone by then). */
function serverReports(): ReturnType<typeof holdReports> {
	held ??= holdReports();
	return held;
}

const core = defineFacet((facet) => {
	facet.serve(Busy, (_, self) => {
		const counts = self.document(Counts);
		return {
			counts: self.derive([counts], ([value]) => value),
			set: async (n, ctx) => {
				await counts.change((draft) => {
					draft.tasks = n;
				}, ctx);
				return null;
			},
		};
	});
	facet.serve(Echo, () => ({ echo: async (n) => n }));
	facet.serve(Control, (_params, _principal, self) => {
		const busy = self.get(Busy, {});
		const echo = self.get(Echo, {});
		return {
			crash: async (code) => {
				setTimeout(() => process.exit(code), 10);
				return null;
			},
			fatal: async (message) => {
				setTimeout(() => {
					throw new Error(message);
				}, 10);
				return null;
			},
			block: async (ms) => {
				setTimeout(() => {
					const until = Date.now() + ms;
					while (Date.now() < until) {}
				}, 10);
				return null;
			},
			blockThenCrash: async (ms) => {
				setTimeout(() => {
					const until = Date.now() + ms;
					while (Date.now() < until) {}
					process.exit(9);
				}, 10);
				return null;
			},
			unlink: async () => {
				// After this call returned: its answer may or may not reach the server before the link closes.
				setImmediate(() => parentLink.close());
				return null;
			},
			busy: async (ms, ctx) => {
				await busy.set(1, ctx);
				// After the call settled (its ctx sealed, maybe this object ended): through the host.
				setTimeout(async () => {
					const counts = await host.get(Busy, {}, BACKGROUND_CONTEXT);
					await counts.set(0, BACKGROUND_CONTEXT);
					counts.release();
				}, ms);
				return null;
			},
			localCalls: async (n, ctx) => {
				const before = sent;
				for (let i = 0; i < n; i++) await echo.echo(i, ctx);
				return sent - before;
			},
			report: async (text) => {
				const reports = await serverReports();
				reports.report(text, BACKGROUND_CONTEXT).catch(() => {});
				return null;
			},
			reportAndExit: async (text) => {
				const reports = await serverReports();
				reports.report(text, BACKGROUND_CONTEXT).catch(() => {});
				process.exit(7);
			},
		};
	});
});

/** Closes its IPC channel and blocks (20 s) before `workerMain`'s own disconnect listener runs: it lives on without it. */
function disconnectAndBlock(): void {
	process.prependOnceListener("disconnect", () => {
		const until = Date.now() + 20_000;
		while (Date.now() < until) {}
	});
	process.disconnect?.();
}

workerMain(
	async ({ address, start, parent, plugins, onClose }, ctx) => {
		const behaviour = start as WorkerBehaviour;
		if (behaviour.exit !== undefined) process.exit(behaviour.exit);
		if (behaviour.fatal !== undefined) throw new Error(behaviour.fatal);
		const worker = createHost({ address, principal: { kind: "worker" }, onError: () => {} });
		host = worker;
		if (behaviour.rejectReload === true) {
			worker.reload = async () => {
				throw new Error("reload rejected");
			};
		}
		onClose(async () => {
			if (behaviour.log !== undefined) appendFileSync(behaviour.log, "host\n");
			await worker.close(BACKGROUND_CONTEXT);
		});
		onClose(async () => {
			if (behaviour.closeMs !== undefined) await sleep(behaviour.closeMs);
			if (behaviour.log !== undefined) appendFileSync(behaviour.log, "store\n");
		});
		onClose(async () => {
			if (behaviour.lazyOnClose === undefined) return;
			const imported = await import("./lazy-close.ts").then(
				({ closed }) => closed,
				(error: { readonly code?: string }) => `${error.code}`,
			);
			writeFileSync(behaviour.lazyOnClose, imported);
		});
		if (behaviour.connect === false) await sleep(1e9, undefined, { signal: ctx.abortSignal });
		if (behaviour.connectMs !== undefined) await sleep(behaviour.connectMs, undefined, { signal: ctx.abortSignal });
		if (behaviour.connectAfter !== undefined) await fileExists(behaviour.connectAfter, ctx.abortSignal);
		if (behaviour.disconnectBeforeConnect === true) disconnectAndBlock();
		// fd 3 is the IPC channel of a forked child (`stdio: [.., "ipc"]`).
		if (behaviour.holdsChannel === true) spawn("sleep", ["60"], { stdio: ["ignore", "ignore", "ignore", 3] });
		parentLink = parent;
		worker.connect(parent, { principal: { kind: "server" }, trusted: true }, ctx);
		if (behaviour.loadMs !== undefined) await sleep(behaviour.loadMs, undefined, { signal: ctx.abortSignal });
		if (behaviour.loadAfter !== undefined) await fileExists(behaviour.loadAfter, ctx.abortSignal);
		if (behaviour.hang === true) await sleep(1e9, undefined, { signal: ctx.abortSignal });
		if (behaviour.noLoad === true) return undefined;
		try {
			await plugins.load(worker, { kind: "worker", core: [{ name: "@test/core", facet: core }] }, ctx);
		} catch (error) {
			if (behaviour.catchLoad !== true || !(error instanceof PluginError)) throw error;
		}
		if (behaviour.disconnectAndBlock === true) setTimeout(disconnectAndBlock, 300);
		if (behaviour.reportAtStart !== undefined) {
			const reports = await worker.get(Reports, {}, ctx);
			await reports.report(behaviour.reportAtStart, ctx);
			reports.release();
		}
		const calls = behaviour.localCalls;
		if (calls !== undefined) {
			setTimeout(async () => {
				const echo = await worker.get(Echo, {}, BACKGROUND_CONTEXT);
				const before = sent;
				for (let i = 0; i < calls; i++) await echo.echo(i, BACKGROUND_CONTEXT);
				process.stdout.write(`local calls sent ${sent - before}\n`);
				echo.release();
			}, 300);
		}
		return { busy: (await worker.get(Busy, {}, ctx)).counts };
	},
	{
		hostPackages: { "@earendil-works/chord": chord },
		redact: (error) => ({
			message: String(error instanceof Error ? error.message : error).replace(/secret\S*/g, "[redacted]"),
		}),
		// Its errors on stderr, as an app logs them: the server keeps the tail private.
		onError: (error) => console.error(error),
	},
);

/** Resolves once the file at `path` exists (checked every 10 ms); rejects at `signal`'s abort. */
async function fileExists(path: string, signal: AbortSignal | undefined): Promise<void> {
	while (!existsSync(path)) await sleep(10, undefined, { signal });
}
