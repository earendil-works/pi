// Tests of the workers component (slice 10 §3, §4): starts on demand (the link made at the fork, `started` on
// `connect`, the start timer covering only the start), failures that stay (a crash, a `fatal`, a failed start: no fork
// for a new hold, holders `failed { waiting }`) until `retry` or a rollout, a running worker's lost link (also its own
// close of it, an exit 0 nobody asked for) recovered from once a minute, idle stops and `busy`, `stop` and its
// suspension, the per-address queue, `close`, the rollout step, nothing kept of 1,000 addresses, and the worker base
// (an edit after its build runs in no worker; forks without source maps; a start waits for the build; a broken entry
// fails every start; close keeps the files until its workers exited), a worker's exit published only after its link's
// work ended, and its incarnation in the state before its first call is handled.

import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { withAbortSignal } from "../../../src/context/index.ts";
import { arr, local, method, obj, remote, str } from "../../../src/contracts/index.ts";
import { isChordError } from "../../../src/data/index.ts";
import { defineDocument } from "../../../src/documents/index.ts";
import { allow, createHost, defineFacet, deny } from "../../../src/host/index.ts";
import { memoryLinkPair } from "../../../src/link/index.ts";
import type { RolloutHost } from "../../../src/node/plugins/index.ts";
import type { Workers } from "../../../src/node/workers/index.ts";
import { constant } from "../../../src/state/index.ts";
import { expectCollected, holdNextCommit, memoryStore } from "../../support.ts";
import { waitFor } from "../../wait-for.ts";
import { Control, Reports, type WorkerBehaviour } from "../fixtures/workers/control.ts";
import { context, ENTRY, type Fleet, fleet, Notes, Session, type TestPrincipal, until } from "./support.ts";

/** A step's hosts as `[host, what]`. */
function listed(hosts: readonly RolloutHost[]) {
	return hosts.map((entry) => [
		entry.host,
		entry.kind === "reloaded"
			? entry.report.plugins
			: entry.kind === "stopped"
				? "stopped"
				: (entry.error as Error).message,
	]);
}

/** The state entry of `id`. */
const stateOf = (state: unknown, id: string) =>
	(state as Record<string, { status: string; pid?: number; incarnation?: string; error?: { message: string } }>)[
		`session|${id}`
	];

/**
 * A worker `start` whose first call tells `entered`, waits until `open()` and starts its child with `first`; later starts
 * are plain.
 */
function gatedStart(first: WorkerBehaviour = {}) {
	const entered = Promise.withResolvers<void>();
	const gate = Promise.withResolvers<void>();
	let gated = true;
	const start = async (): Promise<WorkerBehaviour> => {
		if (!gated) return {};
		gated = false;
		entered.resolve();
		await gate.promise;
		return first;
	};
	return { start, entered: entered.promise, open: () => gate.resolve() };
}

/** The outcomes of the server's `chord.resolve` spans, in the order they ended. */
function resolveOutcomes(telemetry: InMemoryTelemetryContext): unknown[] {
	return telemetry
		.getSpans()
		.filter(({ name }) => name === "chord.resolve")
		.map(({ attributes }) => attributes.outcome);
}

/** Holds the timers of `ms` (the test fires one with `held()`); the others run. `restore` ends it. */
function holdTimer(ms: number) {
	const original = globalThis.setTimeout;
	let held: (() => void) | undefined;
	const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
		fn: () => void,
		delay?: number,
		...args: unknown[]
	) => {
		if (delay !== ms) return original(fn, delay, ...args);
		held = fn;
		return original(() => {}, 60_000);
	}) as typeof setTimeout);
	return { held: () => held, restore: () => spy.mockRestore() };
}

/** The workers component's source: its timers are the ones `shortGrace` shortens. */
const WORKERS_SOURCE = fileURLToPath(new URL("../../../src/node/workers/workers.ts", import.meta.url));

/**
 * Runs the workers component's grace (the 5 s a stopping child, or one whose link is gone, gets before its tree is
 * killed) for 300 ms in this test: a test of what follows the kill need not wait it out (each of these waited 5 to
 * 10 s). Only that timer changes, told by its length and its caller's file: the host's reload drain waits 5 s too.
 */
function shortGrace(): void {
	const original = globalThis.setTimeout;
	const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
		fn: () => void,
		delay?: number,
		...args: unknown[]
	) => {
		const grace = delay === 5_000 && new Error().stack?.includes(WORKERS_SOURCE) === true;
		return original(fn, grace ? 300 : delay, ...args);
	}) as typeof setTimeout);
	onTestFinished(() => spy.mockRestore());
}

/** A temporary directory for the files that open a fixture worker's gates (`connectAfter`, `loadAfter`). */
async function gateDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "chord-workers-gate-"));
	onTestFinished(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

/** The server's journal of its workers' reports. */
const Journal = local("test.journal", {
	version: 1,
	params: {},
	members: { lines: arr(str()), append: method(str()) },
});

const LINES = { schema: obj({ lines: arr(str()) }), version: 1, initial: () => ({ lines: [] }) } as const;

const Lines = defineDocument("lines", LINES);

const StoredLines = defineDocument("lines", { ...LINES, persist: true, checkpointWhen: () => false });

/**
 * A server facet serving `Reports` into `Journal` (persisted when `persist`): a report is `received` (with what
 * `seen` says of its call), waits for `before`, then appends its text in a transaction under its call's `ctx`;
 * `outcomes` gets how that ended.
 */
function reporting(
	log: { readonly received: string[]; readonly outcomes: string[] },
	options: {
		readonly persist?: boolean;
		readonly before?: Promise<void>;
		readonly seen?: (incarnation: string) => string;
	} = {},
) {
	return defineFacet<TestPrincipal>((facet) => {
		facet.serve(Journal, (_, self) => {
			const lines = self.document(options.persist === true ? StoredLines : Lines);
			return {
				lines: self.derive([lines], ([value]) => value.lines),
				append: async (text, ctx) => {
					await lines.change((draft) => void draft.lines.push(text), ctx);
					return null;
				},
			};
		});
		facet.serve(Reports, (_params, _principal, self) => {
			const journal = self.get(Journal, {});
			return {
				report: async (text, ctx) => {
					log.received.push(options.seen === undefined ? text : `${text} ${options.seen(ctx.incarnation)}`);
					await options.before;
					await journal.append(text, ctx).then(
						() => log.outcomes.push(`${text} committed`),
						(error: unknown) => log.outcomes.push(`${text} ${isChordError(error) ? error.code : "threw"}`),
					);
					return null;
				},
			};
		});
	});
}

/** Whether process `pid` lives. */
function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

describe("starts on demand", () => {
	it("starts a worker for the first hold: starting, then running; its link binds the holder", async () => {
		const { server, workers, starts } = await fleet();
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1") !== undefined);
		expect(stateOf(workers.state.value, "S1")?.status).toBe("starting");
		await until(() => notes.state.value.kind === "live");
		expect(notes.label.value).toBe("S1 v1");
		await until(() => stateOf(workers.state.value, "S1")?.status === "running");
		expect(starts).toEqual(["session|S1"]);
		notes.release();
	});

	it("passes admit to its route: a denied principal starts no worker, an allowed one does (slice 14 §2.3)", async () => {
		const denied = await fleet({ admit: () => constant(deny("no workers for you")) });
		const refused = denied.server.hold(Notes, { id: "S1" }, context);
		await until(() => refused.state.value.kind === "failed");
		expect(refused.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "denied", error: { code: "forbidden", message: "no workers for you" } },
		});
		// Nothing forked, nothing even asked to start.
		expect([denied.starts, stateOf(denied.workers.state.value, "S1")]).toEqual([[], undefined]);
		refused.release();
		const allowed = await fleet({ admit: () => constant(allow(null)) });
		const notes = allowed.server.hold(Notes, { id: "S1" }, context);
		await until(() => notes.state.value.kind === "live");
		expect(allowed.starts).toEqual(["session|S1"]);
		notes.release();
	});

	it("binds through a load longer than the heartbeat: the link is made at the fork, the worker connects first", async () => {
		const { server, behaviours } = await fleet({ heartbeat: { ping: 50, close: 200 } });
		behaviours.set("S1", { loadMs: 600 });
		const notes = await server.get(Notes, { id: "S1" }, context);
		expect(notes.label.value).toBe("S1 v1");
		notes.release();
	});
});

describe('the worker base (decision "Workers start from the base code the server booted with")', () => {
	it("a worker started after an edit of the entry's imported source runs the code the base was built with", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chord-workers-base-"));
		// The fixture worker, plus a line naming its label and the file it was forked from.
		await writeFile(join(dir, "label.ts"), 'export const label = "boot";\n');
		await writeFile(
			join(dir, "entry.ts"),
			[
				`import ${JSON.stringify(ENTRY)};`,
				'import { label } from "./label.ts";',
				'process.stdout.write(["label", label, process.argv[1]].join(" ") + "\\n");',
			].join("\n"),
		);
		const { server, workers, output } = await fleet({ entry: join(dir, "entry.ts") });
		expect(workers.built).toBeUndefined();
		const built = await workers.build();
		expect(built.kind === "built" ? [...built.inputs.keys()] : built).toEqual(
			expect.arrayContaining([join(dir, "entry.ts"), join(dir, "label.ts"), ENTRY]),
		);
		// Half way through an edit: the source on disk no longer even parses.
		await writeFile(join(dir, "label.ts"), "export const label = ;\n");
		const notes = await server.get(Notes, { id: "S1" }, context);
		expect(notes.label.value).toBe("S1 v1");
		const line = output.find((each) => each.startsWith("session|S1 label "));
		expect(line).toMatch(/^session\|S1 label boot /);
		notes.release();
		// The worker ran from the bundle's file, which the component's close removes.
		const forkedFrom = line!.split(" ")[3]!;
		expect(existsSync(forkedFrom)).toBe(true);
		await workers.close(context);
		expect(existsSync(forkedFrom)).toBe(false);
		await rm(dir, { recursive: true, force: true });
	});

	it("forks without --enable-source-maps: Node parses no map of the base, whose maps lie beside its files", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chord-workers-maps-"));
		await writeFile(
			join(dir, "entry.ts"),
			[
				`import ${JSON.stringify(ENTRY)};`,
				'process.stdout.write(["maps", process.sourceMapsEnabled, process.argv[1]].join(" ") + "\\n");',
			].join("\n"),
		);
		const { server, workers, output } = await fleet({ entry: join(dir, "entry.ts") });
		const notes = await server.get(Notes, { id: "S1" }, context);
		const line = output.find((each) => each.startsWith("session|S1 maps "));
		const [, , enabled, forkedFrom] = line!.split(" ");
		expect(enabled).toBe("false");
		expect(existsSync(`${forkedFrom}.map`)).toBe(true);
		notes.release();
		await workers.close(context);
		await rm(dir, { recursive: true, force: true });
	});

	it("close keeps the base's files until its workers exited: a closer's first lazy import still loads (Astra)", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chord-workers-base-"));
		const { server, workers, behaviours, errors } = await fleet();
		behaviours.set("S1", { lazyOnClose: join(dir, "closed") });
		(await server.get(Notes, { id: "S1" }, context)).release();
		await workers.close(context);
		expect(await readFile(join(dir, "closed"), "utf8")).toBe("lazy chunk loaded at close");
		expect(errors).toEqual([]);
		await rm(dir, { recursive: true, force: true });
	});

	it("a start waits for the base's build, and starts it when nothing did", async () => {
		const { server, workers, starts } = await fleet();
		expect(workers.built).toBeUndefined();
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => notes.state.value.kind === "live");
		expect(workers.built?.kind).toBe("built");
		expect(starts).toEqual(["session|S1"]);
		notes.release();
	});

	it("a broken entry fails its build and every start (worker_failed, the public start error); nothing forks", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chord-workers-base-"));
		await writeFile(join(dir, "entry.ts"), "export const broken = ;\n");
		const { server, workers, errors, starts } = await fleet({ entry: join(dir, "entry.ts") });
		const built = await workers.build();
		expect(built.kind === "failed" ? (built.error as Error).message : built).toMatch(/Unexpected ";"/);
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => notes.state.value.kind === "failed");
		expect(notes.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "waiting", error: { code: "unavailable", message: "worker failed to start" } },
		});
		notes.release();
		// The app's start data is not asked for: the base fails the start first.
		expect(starts).toEqual([]);
		expect(errors).toMatchObject([{ kind: "worker_failed", address: "session|S1" }]);
		expect(stateOf(workers.state.value, "S1")?.status).toBe("failed");
		await rm(dir, { recursive: true, force: true });
	});
});

describe("the close and baseDir (ERNDL-1294 round 1, must 7: a guard)", () => {
	it("a route closing after its workers closed never touches a later fleet's baseDir (Astra 2)", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chord-workers-fleets-"));
		const baseDir = join(dir, "bases");
		const a = await fleet({ baseDir });
		(await a.server.get(Notes, { id: "S1" }, context)).release();
		await a.workers.close(context);
		const b = await fleet({ baseDir });
		const held = await b.server.get(Notes, { id: "S1" }, context);
		const file = join(baseDir, "worker.mjs");
		expect(existsSync(file)).toBe(true);
		await a.server.close(context);
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(existsSync(file)).toBe(true);
		held.release();
		await rm(dir, { recursive: true, force: true });
	});
});

describe("failures stay until retry or a rollout (R2)", () => {
	it("a start that throws fails the address: holders fail waiting with it, a new hold forks nothing; retry starts it", async () => {
		let fail = true;
		const { server, workers, errors, starts } = await fleet({
			start: async () => {
				if (fail) throw new Error("no data dir");
				return {};
			},
		});
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => notes.state.value.kind === "failed");
		expect(notes.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "waiting", error: { code: "unavailable", message: "worker failed to start" } },
		});
		expect(stateOf(workers.state.value, "S1")).toMatchObject({
			status: "failed",
			error: { message: "worker failed to start" },
		});
		const again = server.hold(Notes, { id: "S1" }, context);
		await until(() => again.state.value.kind === "failed");
		expect(starts).toEqual(["session|S1"]);
		// The full error only for the app's logs (decision "Slice 10 fix round, worker errors in public").
		expect(errors).toMatchObject([
			{ kind: "worker_failed", address: "session|S1", error: { message: "no data dir" } },
		]);
		fail = false;
		await workers.retry(Session({ id: "S1" }), context);
		await until(() => notes.state.value.kind === "live" && again.state.value.kind === "live");
		expect(stateOf(workers.state.value, "S1")?.status).not.toBe("failed");
		notes.release();
		again.release();
	});

	it("a crash after ready stays failed (worker_exited, worker_failed), nothing restarts", async () => {
		const { server, workers, errors, starts } = await fleet();
		const notes = await server.get(Notes, { id: "S1" }, context);
		const control = await server.get(Control, { id: "S1" }, context);
		await control.crash(7, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		expect(stateOf(workers.state.value, "S1")?.error?.message).toBe("worker exited (code 7)");
		expect(errors.map(({ kind }) => kind)).toEqual(["worker_exited", "worker_failed"]);
		await until(() => notes.state.value.kind === "failed");
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(starts).toEqual(["session|S1"]);
		notes.release();
		control.release();
	});

	it("a fatal crosses redacted: the secret never reaches the public state", async () => {
		const { server, workers, errors, behaviours } = await fleet();
		behaviours.set("S1", { fatal: "boom secret-token-123" });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		expect(stateOf(workers.state.value, "S1")?.error?.message).toBe("boom [redacted]");
		// Public: the state; the report's stderr tail is the app's to redact (a later test).
		expect(JSON.stringify(workers.state.value)).not.toContain("secret");
		expect(errors.find(({ kind }) => kind === "worker_failed")).toMatchObject({
			error: { message: "boom [redacted]" },
		});
		notes.release();
	});

	it("a running worker's lost link (a blocked event loop past the heartbeat): killed after the grace, its holders get a new worker past the lock file the kill left; a second within a minute fails the address", async () => {
		shortGrace();
		const { server, workers, starts, errors } = await fleet({ heartbeat: { ping: 100, close: 300 } });
		const notes = await server.get(Notes, { id: "S1" }, context);
		const control = await server.get(Control, { id: "S1" }, context);
		await control.block(20_000, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "stopping");
		// SIGKILL skipped the child's exit hooks: on macOS and the BSDs its lock's socket file was left; the new child takes
		// the lock past it (the kernel freed the flock with the killed one).
		await until(() => starts.length === 2 && notes.state.value.kind === "live");
		await until(() => stateOf(workers.state.value, "S1")?.status === "running");
		expect(errors).toMatchObject([
			{ kind: "worker_link_lost", address: "session|S1", error: { message: "worker: link lost" } },
		]);
		// The new worker loses its link too: no restart loop, the address fails until `retry`.
		await until(() => control.state.value.kind === "live");
		await control.block(20_000, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		expect(stateOf(workers.state.value, "S1")?.error?.message).toBe("worker lost its link");
		expect(errors.find(({ kind }) => kind === "worker_failed")).toMatchObject({
			error: { message: "worker: link lost" },
		});
		await until(() => notes.state.value.kind === "failed");
		expect(starts).toEqual(["session|S1", "session|S1"]);
		notes.release();
		control.release();
	});

	it("a running worker that closes its own link (its heartbeat found the server silent) and exits 0 is a lost link: its holders get a new worker; a second within a minute fails the address", async () => {
		const { server, workers, starts, errors } = await fleet();
		const notes = await server.get(Notes, { id: "S1" }, context);
		const control = await server.get(Control, { id: "S1" }, context);
		// Its answer may lose the race with the worker's close of its link: either is an outcome.
		await control.unlink(context).catch(() => null);
		await until(() => starts.length === 2 && notes.state.value.kind === "live");
		await until(() => stateOf(workers.state.value, "S1")?.status === "running");
		expect(errors).toMatchObject([
			{ kind: "worker_link_lost", address: "session|S1", error: { message: "worker: link lost" } },
		]);
		await until(() => control.state.value.kind === "live");
		await control.unlink(context).catch(() => null);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		expect(stateOf(workers.state.value, "S1")?.error?.message).toBe("worker lost its link");
		expect(errors.map(({ kind }) => kind)).toEqual(["worker_link_lost", "worker_exited", "worker_failed"]);
		await until(() => notes.state.value.kind === "failed");
		expect(starts).toEqual(["session|S1", "session|S1"]);
		notes.release();
		control.release();
	});

	// Astra, ERNDL-1786 review round 1: the address went with its last holder, and its recovery with it.
	it("a second lost link within a minute fails the address also when its last holder left after the first", async () => {
		const { server, workers, starts, errors } = await fleet();
		const first = await server.get(Control, { id: "S1" }, context);
		await first.unlink(context).catch(() => null);
		first.release();
		await until(() => errors.length === 1);
		expect(errors.map(({ kind }) => kind)).toEqual(["worker_link_lost"]);
		const next = await server.get(Control, { id: "S1" }, context);
		await next.unlink(context).catch(() => null);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		expect(errors.map(({ kind }) => kind)).toEqual(["worker_link_lost", "worker_exited", "worker_failed"]);
		expect(starts).toEqual(["session|S1", "session|S1"]);
		next.release();
	});

	it("an exit before started fails the start; a worker that never connects is killed at the start timer", async () => {
		const { server, workers, behaviours, errors } = await fleet();
		behaviours.set("S1", { exit: 3 });
		const exited = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		expect(stateOf(workers.state.value, "S1")?.error?.message).toBe("worker failed to start");
		expect(errors.find(({ kind }) => kind === "worker_failed")).toMatchObject({
			error: { message: expect.stringContaining("exited before it was ready (code 3)") },
		});
		exited.release();
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			behaviours.set("S2", { connect: false });
			const silent = server.hold(Notes, { id: "S2" }, context);
			await waitFor(() => expect(stateOf(workers.state.value, "S2")?.status).toBe("starting"));
			await vi.advanceTimersByTimeAsync(60_000);
			await waitFor(() => expect(stateOf(workers.state.value, "S2")?.status).toBe("failed"));
			expect(stateOf(workers.state.value, "S2")?.error?.message).toBe("worker failed to start");
			expect(errors.findLast(({ kind }) => kind === "worker_failed")).toMatchObject({
				error: { message: expect.stringContaining("did not start within 60 s") },
			});
			silent.release();
		} finally {
			vi.useRealTimers();
		}
	});

	it("the start timer covers only the start: a slow load after connecting is not killed (Q4)", async () => {
		const { server, workers, behaviours } = await fleet();
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			behaviours.set("S1", { hang: true });
			const notes = server.hold(Notes, { id: "S1" }, context);
			// The incarnation comes with the link's handshake, after `started` cleared the start timer: a forked worker
			// connects in its own time, so advancing the clock before it would fire the timer (CI flake).
			await waitFor(() => expect(stateOf(workers.state.value, "S1")?.incarnation).toBeDefined());
			expect(stateOf(workers.state.value, "S1")?.status).toBe("starting");
			await vi.advanceTimersByTimeAsync(120_000);
			expect(stateOf(workers.state.value, "S1")?.status).toBe("starting");
			expect(notes.state.value.kind).toBe("loading");
			notes.release();
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("keep-alive (D9, R3, Q5)", () => {
	it("stops a worker idle since idleMs; a hold keeps one running; busy keeps it too", async () => {
		const { server, workers } = await fleet({ idleMs: 200 });
		const held = await server.get(Notes, { id: "held" }, context);
		const released = await server.get(Notes, { id: "free" }, context);
		const control = await server.get(Control, { id: "busy" }, context);
		await control.busy(1_500, context);
		control.release();
		released.release();
		await until(() => stateOf(workers.state.value, "free") === undefined);
		await new Promise((resolve) => setTimeout(resolve, 600));
		expect(stateOf(workers.state.value, "held")?.status).toBe("running");
		expect(stateOf(workers.state.value, "busy")?.status).toBe("running");
		await until(() => stateOf(workers.state.value, "busy") === undefined);
		held.release();
	});

	it("1,000 sequential local calls in a worker nobody holds send no message (Sol)", async () => {
		const { server, behaviours, output } = await fleet();
		behaviours.set("S1", { localCalls: 1_000 });
		// Released at once: the calls run 300 ms after the load, with no hold arriving (no reference keeps it busy).
		(await server.get(Notes, { id: "S1" }, context)).release();
		await until(() => output.some((line) => line.startsWith("session|S1 local calls sent")));
		expect(output).toContain("session|S1 local calls sent 0");
	});
});

describe("stop", () => {
	it("suspends while held: holders fail waiting suspended, nothing starts; forgotten with the last holder (Q3)", async () => {
		const { server, workers, starts } = await fleet();
		const notes = await server.get(Notes, { id: "S1" }, context);
		await workers.stop(Session({ id: "S1" }), context);
		expect(stateOf(workers.state.value, "S1")).toBeUndefined();
		await until(() => notes.state.value.kind === "failed");
		expect(notes.state.value).toMatchObject({
			cause: { kind: "waiting", error: { message: "session|S1: suspended" } },
		});
		expect(starts).toEqual(["session|S1"]);
		notes.release();
		await new Promise((resolve) => setTimeout(resolve, 20));
		const again = await server.get(Notes, { id: "S1" }, context);
		expect(starts).toEqual(["session|S1", "session|S1"]);
		again.release();
	});

	it("a stop during a start waits for it, then stops; a start during a stop waits for its exit", async () => {
		const { server, workers, behaviours, starts } = await fleet();
		behaviours.set("S1", { loadMs: 300 });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1") !== undefined);
		await workers.stop(Session({ id: "S1" }), context);
		expect(stateOf(workers.state.value, "S1")).toBeUndefined();
		notes.release();
		await new Promise((resolve) => setTimeout(resolve, 20));
		behaviours.set("S1", { log: undefined });
		const again = await server.get(Notes, { id: "S1" }, context);
		const stopping = workers.stop(Session({ id: "S1" }), context);
		again.release();
		await stopping;
		const third = await server.get(Notes, { id: "S1" }, context);
		expect(starts).toHaveLength(3);
		third.release();
	});

	// ERNDL-1293: the route refuses the link a start returns while its address is still suspended; that close was taken
	// for a lost link of a starting child, a failed start.
	it("a stop asked before the start forked: the link the route refuses is that stop, no failure; retry starts it again", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const gated = gatedStart();
		const { server, workers, errors, hostErrors, starts } = await fleet({ start: gated.start, telemetry });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await gated.entered;
		const stopping = workers.stop(Session({ id: "S1" }), context);
		gated.open();
		await stopping;
		// The stop resolves once the refused child's exit was published: its turn knew the route refused the link. The
		// route's answer comes before the queued stop's turn (both follow the start's promise, the stop one step later);
		// this pins that order (D120).
		expect(stateOf(workers.state.value, "S1")).toBeUndefined();
		expect([errors, hostErrors, resolveOutcomes(telemetry)]).toEqual([[], [], ["refused"]]);
		expect(notes.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "waiting", error: { message: "session|S1: suspended" } },
		});
		await workers.retry(Session({ id: "S1" }), context);
		await until(() => notes.state.value.kind === "live");
		expect(starts).toEqual(["session|S1", "session|S1"]);
		expect(resolveOutcomes(telemetry)).toEqual(["refused", "linked"]);
		notes.release();
	});

	it("a stop asked after the start forked, before it returned its link: the refused link is that stop, no failure", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const { server, workers, errors, hostErrors, behaviours } = await fleet({ telemetry });
		// The child connects once the stop was asked: the stop lands between the fork and the link.
		const connect = join(await gateDir(), "connect");
		behaviours.set("S1", { connectAfter: connect });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "starting");
		const stopping = workers.stop(Session({ id: "S1" }), context);
		await writeFile(connect, "");
		await stopping;
		await until(() => stateOf(workers.state.value, "S1") === undefined);
		expect([errors, hostErrors, resolveOutcomes(telemetry)]).toEqual([[], [], ["refused"]]);
		expect(notes.state.value).toMatchObject({ cause: { error: { message: "session|S1: suspended" } } });
		notes.release();
	});

	// ERNDL-1293 round 1 (Opus M1, Fable M1): the start's rejection was reported `resolve_failed` and failed the span.
	it("a child that drops its link, or exits, before started while a stop waits on its start ends as that stop: reaped by the grace, no failure anywhere", async () => {
		shortGrace();
		for (const behaviour of [{ disconnectBeforeConnect: true }, { exit: 0 }] satisfies WorkerBehaviour[]) {
			const telemetry = new InMemoryTelemetryContext();
			const gated = gatedStart(behaviour);
			const { server, workers, errors, hostErrors } = await fleet({ start: gated.start, telemetry });
			const notes = server.hold(Notes, { id: "S1" }, context);
			await gated.entered;
			const stopping = workers.stop(Session({ id: "S1" }), context);
			gated.open();
			const started = Date.now();
			await stopping;
			// The grace (5 s), not the start timer (60 s).
			expect(Date.now() - started).toBeLessThan(15_000);
			await until(() => stateOf(workers.state.value, "S1") === undefined);
			expect([errors, hostErrors, resolveOutcomes(telemetry)]).toEqual([[], [], ["refused"]]);
			expect(notes.state.value).toMatchObject({ cause: { error: { message: "session|S1: suspended" } } });
			await workers.retry(Session({ id: "S1" }), context);
			await until(() => notes.state.value.kind === "live");
			notes.release();
		}
	});

	// ERNDL-1293 round 1 (Astra M1): the grace took the cause it captured when it was armed, before the stop.
	it("a stop asked after a starting child dropped its link, before its grace ends, is that stop", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const { server, workers, errors, hostErrors, behaviours } = await fleet({ telemetry });
		behaviours.set("S1", { disconnectBeforeConnect: true });
		const grace = holdTimer(5_000);
		try {
			const notes = server.hold(Notes, { id: "S1" }, context);
			await until(() => grace.held() !== undefined);
			expect(stateOf(workers.state.value, "S1")?.status).toBe("starting");
			const stopping = workers.stop(Session({ id: "S1" }), context);
			grace.held()!();
			await stopping;
			await until(() => stateOf(workers.state.value, "S1") === undefined);
			expect([errors, hostErrors, resolveOutcomes(telemetry)]).toEqual([[], [], ["refused"]]);
			notes.release();
		} finally {
			grace.restore();
		}
	});

	// ERNDL-1293 round 1 (Opus 1b) and round 2 (Fable M1, D120): a stop, then a retry during the start, then the child
	// drops its link before started. The route resolves again (the start ran under a stop the retry lifted): a new
	// worker serves the holder, before or after the fork.
	it("a retry during the start, then the child drops its link before started: the route resolves again and a new worker serves the holder", async () => {
		shortGrace();
		for (const forked of [false, true]) {
			// Before the fork: the start waits for its start data. After: the child waits a second before it drops its link.
			const gated = gatedStart({ disconnectBeforeConnect: true });
			const { server, workers, errors, hostErrors, behaviours, starts } = await fleet(
				forked ? {} : { start: gated.start },
			);
			if (forked) behaviours.set("S1", { connectMs: 1_000, disconnectBeforeConnect: true });
			const notes = server.hold(Notes, { id: "S1" }, context);
			if (forked) {
				await until(() => stateOf(workers.state.value, "S1")?.status === "starting");
				behaviours.delete("S1");
			} else {
				await gated.entered;
			}
			const stopping = workers.stop(Session({ id: "S1" }), context);
			await workers.retry(Session({ id: "S1" }), context);
			gated.open();
			await stopping;
			await until(() => notes.state.value.kind === "live");
			expect([forked, starts, errors, hostErrors]).toEqual([forked, ["session|S1", "session|S1"], [], []]);
			expect(stateOf(workers.state.value, "S1")?.status).toBe("running");
			notes.release();
		}
	});

	// ERNDL-1293 round 2 (Astra M1, trace a): the last release lifted the route's suspension, the workers' marker stayed,
	// and the new holder failed while the workers' state showed nothing a rollout would recover.
	it("a stop, the last release and a new hold, then the child exits before started: a new worker serves the new holder", async () => {
		const gated = gatedStart({ exit: 0 });
		const { server, workers, errors, hostErrors, starts, plugins } = await fleet({ start: gated.start });
		const first = server.hold(Notes, { id: "S1" }, context);
		await gated.entered;
		const stopping = workers.stop(Session({ id: "S1" }), context);
		first.release();
		const next = server.hold(Notes, { id: "S1" }, context);
		gated.open();
		await stopping;
		await until(() => next.state.value.kind === "live");
		expect([starts, errors, hostErrors]).toEqual([["session|S1", "session|S1"], [], []]);
		// A rollout finds nothing left to recover.
		await plugins.rollout([workers.step("workers")], await plugins.build([], context), context);
		expect(starts).toEqual(["session|S1", "session|S1"]);
		next.release();
	});

	// ERNDL-1293 round 2 (Astra M1, trace b): the exit was read as the stop before its publication; a retry meanwhile
	// came too late for the workers' marker, and the holder failed.
	it("a stop, the child exits before started, a retry before the exit is published: a new worker serves the holder", async () => {
		const store = await memoryStore();
		const gated = gatedStart({ exit: 0 });
		const { server, workers, errors, hostErrors, starts } = await fleet({ start: gated.start, store });
		const publishing = Promise.withResolvers<void>();
		const publish = Promise.withResolvers<void>();
		const settled = vi.spyOn(store, "settled").mockImplementationOnce(() => {
			publishing.resolve();
			return publish.promise;
		});
		try {
			const notes = server.hold(Notes, { id: "S1" }, context);
			await gated.entered;
			const stopping = workers.stop(Session({ id: "S1" }), context);
			gated.open();
			await publishing.promise;
			await workers.retry(Session({ id: "S1" }), context);
			publish.resolve();
			await stopping;
			await until(() => notes.state.value.kind === "live");
			expect([starts, errors, hostErrors]).toEqual([["session|S1", "session|S1"], [], []]);
			notes.release();
		} finally {
			publish.resolve();
			settled.mockRestore();
			await workers.close(context);
			await server.close(context);
			await store.close(context);
		}
	});

	// ERNDL-1293 round 2 (keeper's note 1, D120): after a retry during a start the route took the healthy child's link,
	// then the stop queued behind the start stopped it and the route started another (start, stop, start).
	it("a retry during the start drops the stop queued behind it: the healthy child it started keeps serving, one start", async () => {
		const gated = gatedStart();
		const { server, workers, errors, hostErrors, starts } = await fleet({ start: gated.start });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await gated.entered;
		const stopping = workers.stop(Session({ id: "S1" }), context);
		await workers.retry(Session({ id: "S1" }), context);
		gated.open();
		await stopping;
		await until(() => notes.state.value.kind === "live");
		const pid = stateOf(workers.state.value, "S1")?.pid;
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect([starts, errors, hostErrors]).toEqual([["session|S1"], [], []]);
		expect(stateOf(workers.state.value, "S1")).toMatchObject({ status: "running", pid });
		expect(notes.state.value.kind).toBe("live");
		notes.release();
	});

	// ERNDL-1293 round 3 (Opus M1, D131 (a)): the last release during the start dropped the queued stop, and `stop`
	// resolved while the worker started and ran (stop, then release, kept it; release, then stop, stopped it).
	it("a stop, then the last release during the start: the route refuses the link, and the worker is gone when the stop resolves", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const gated = gatedStart();
		const { server, workers, errors, hostErrors, starts } = await fleet({ start: gated.start, telemetry });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await gated.entered;
		const stopping = workers.stop(Session({ id: "S1" }), context);
		notes.release();
		gated.open();
		await stopping;
		expect(stateOf(workers.state.value, "S1")).toBeUndefined();
		expect([starts, errors, hostErrors, resolveOutcomes(telemetry)]).toEqual([["session|S1"], [], [], ["refused"]]);
	});

	// ERNDL-1293 round 3 (Astra 1, D131 (c)): a child kept after a stop and a retry stayed marked stopping, so its later
	// crash restarted it silently, and the heartbeat's cut-off of it shut nothing down.
	it("a child kept after a stop and a retry during its start counts its later crash as a crash", async () => {
		const gated = gatedStart();
		const { server, workers, errors, starts } = await fleet({ start: gated.start });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await gated.entered;
		const stopping = workers.stop(Session({ id: "S1" }), context);
		await workers.retry(Session({ id: "S1" }), context);
		gated.open();
		await stopping;
		await until(() => notes.state.value.kind === "live");
		const control = await server.get(Control, { id: "S1" }, context);
		await control.crash(7, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed" || starts.length > 1);
		expect(errors.map(({ kind }) => kind)).toEqual(["worker_exited", "worker_failed"]);
		expect(starts).toEqual(["session|S1"]);
		control.release();
		notes.release();
	});

	it("a child kept after a stop and a retry during its start is shut down when the heartbeat cuts off its link", async () => {
		shortGrace();
		const gated = gatedStart();
		const { server, workers } = await fleet({ start: gated.start, heartbeat: { ping: 100, close: 300 } });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await gated.entered;
		const stopping = workers.stop(Session({ id: "S1" }), context);
		await workers.retry(Session({ id: "S1" }), context);
		gated.open();
		await stopping;
		await until(() => notes.state.value.kind === "live");
		await until(() => stateOf(workers.state.value, "S1")?.status === "running");
		const control = await server.get(Control, { id: "S1" }, context);
		await control.block(3_000, context);
		await until(() => notes.state.value.kind !== "live");
		expect(stateOf(workers.state.value, "S1")?.status).toBe("stopping");
		control.release();
		notes.release();
	});

	// ERNDL-1293 round 3 (Astra 2, D131 (b)): one flag shared by every stop queued behind a start let a held stop's lift
	// drop a later stop of the address nobody held.
	it("each stop queued behind a start keeps its own suspension: a held stop lifted for a new hold is dropped, a stop of the address nobody held still stops the child", async () => {
		const gated = gatedStart();
		const { server, workers, starts } = await fleet({ start: gated.start });
		const first = server.hold(Notes, { id: "S1" }, context);
		await gated.entered;
		const held = workers.stop(Session({ id: "S1" }), context);
		first.release();
		const unheld = workers.stop(Session({ id: "S1" }), context);
		const next = server.hold(Notes, { id: "S1" }, context);
		gated.open();
		await until(() => stateOf(workers.state.value, "S1")?.pid !== undefined);
		const pid = stateOf(workers.state.value, "S1")!.pid!;
		await Promise.all([held, unheld]);
		expect(alive(pid)).toBe(false);
		// The new holder's route resolves again after the stopped child's link dropped.
		await until(() => next.state.value.kind === "live");
		expect(starts).toEqual(["session|S1", "session|S1"]);
		next.release();
	});

	// ERNDL-1293 round 3 (Astra 3, D131 (d)): a stop of the address nobody held marked the starting child, so its exit
	// before its link was a clean stop while the route failed the new holder, and a rollout recovered nothing.
	it("a stop of an address nobody holds marks no starting child: one that exits before its link is a failure a rollout recovers", async () => {
		const gated = gatedStart({ exit: 0 });
		const { server, workers, errors, starts, plugins } = await fleet({ start: gated.start });
		const first = server.hold(Notes, { id: "S1" }, context);
		await gated.entered;
		first.release();
		const stopping = workers.stop(Session({ id: "S1" }), context);
		const next = server.hold(Notes, { id: "S1" }, context);
		gated.open();
		await stopping;
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		expect(errors.map(({ kind }) => kind)).toContain("worker_failed");
		await until(() => next.state.value.kind === "failed");
		await plugins.rollout([workers.step("workers")], await plugins.build([], context), context);
		await until(() => next.state.value.kind === "live");
		expect(starts).toEqual(["session|S1", "session|S1"]);
		next.release();
	});

	// ERNDL-1293 round 1 (Opus's repro 2): a stop on an address nobody holds suspends nothing; it still stops the worker
	// the start makes.
	it("a stop during a start of an address nobody holds stops the worker that start makes; a later hold starts a new one", async () => {
		const gated = gatedStart();
		const { server, workers, errors, hostErrors, starts } = await fleet({ start: gated.start });
		const first = server.hold(Notes, { id: "S1" }, context);
		await gated.entered;
		first.release();
		const stopping = workers.stop(Session({ id: "S1" }), context);
		gated.open();
		await stopping;
		expect(stateOf(workers.state.value, "S1")).toBeUndefined();
		expect([errors, hostErrors]).toEqual([[], []]);
		const later = server.hold(Notes, { id: "S1" }, context);
		await until(() => later.state.value.kind === "live");
		expect(starts).toEqual(["session|S1", "session|S1"]);
		later.release();
	});

	// ERNDL-1293 round 1 (Astra, should 1): the stop marks the start under way, never the address's previous child.
	it("a stop while a replacement waits for the previous child's exit leaves that child's own exit a crash", async () => {
		const { server, workers, starts, errors, behaviours } = await fleet();
		behaviours.set("S1", { disconnectAndBlock: true });
		const notes = await server.get(Notes, { id: "S1" }, context);
		// The child closed its channel and blocks, alive: the route queued its replacement behind its exit.
		await until(() => notes.state.value.kind !== "live");
		const previous = stateOf(workers.state.value, "S1");
		expect(previous?.status).toBe("running");
		behaviours.delete("S1");
		const stopping = workers.stop(Session({ id: "S1" }), context);
		// Its exit before its grace ends: nobody asked it to stop.
		process.kill(previous!.pid!, "SIGKILL");
		await stopping;
		expect(errors.map(({ kind }) => kind)).toEqual(["worker_exited", "worker_failed"]);
		expect(starts).toEqual(["session|S1"]);
		expect(stateOf(workers.state.value, "S1")?.status).toBe("failed");
		notes.release();
	});

	it("runs the worker's closers in reverse order at its stop", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chord-workers-log-"));
		const { server, workers, behaviours } = await fleet();
		behaviours.set("S1", { log: join(dir, "log"), closeMs: 50 });
		const notes = await server.get(Notes, { id: "S1" }, context);
		notes.release();
		await workers.stop(Session({ id: "S1" }), context);
		expect(await readFile(join(dir, "log"), "utf8")).toBe("store\nhost\n");
		await rm(dir, { recursive: true, force: true });
	});
});

describe("close", () => {
	it("cancels a start waiting in start(address): nothing forks; new starts reject; no worker_failed at shutdown", async () => {
		let waiting = false;
		const { server, workers, errors } = await fleet({
			start: async (address, startContext) => {
				if (address.key === "session|wait") {
					waiting = true;
					await new Promise((_, reject) =>
						startContext.abortSignal?.addEventListener("abort", () => reject(startContext.abortSignal?.reason)),
					);
				}
				return {};
			},
		});
		const running = await server.get(Notes, { id: "S1" }, context);
		const waits = server.hold(Notes, { id: "wait" }, context);
		await until(() => waiting);
		await workers.close(context);
		expect(workers.state.value).toEqual({});
		expect(errors).toEqual([]);
		const late = server.hold(Notes, { id: "late" }, context);
		await until(() => late.state.value.kind === "failed");
		expect(late.state.value).toMatchObject({ cause: { error: { code: "released", reason: "closed" } } });
		for (const ref of [running, waits, late]) ref.release();
	});
});

describe("the rollout step (§4)", () => {
	it("ships the current set to running workers, retries held failed ones, lists each", async () => {
		const { server, workers, plugins, label } = await fleet();
		const one = await server.get(Notes, { id: "S1" }, context);
		const two = await server.get(Notes, { id: "S2" }, context);
		const control = await server.get(Control, { id: "S3" }, context);
		const failed = await server.get(Notes, { id: "S3" }, context);
		await control.crash(1, context);
		await until(() => stateOf(workers.state.value, "S3")?.status === "failed");
		await label("v2");
		await until(() => plugins.state.value.dirty.includes("notes"));
		const result = await plugins.rollout(
			[workers.step("workers")],
			await plugins.build(plugins.state.value.dirty, context),
			context,
		);
		const hosts = result.steps[0]!.hosts;
		expect(listed(hosts).sort()).toEqual([
			["session|S1", { added: [], changed: ["notes"], removed: [] }],
			["session|S2", { added: [], changed: ["notes"], removed: [] }],
			["session|S3", { added: ["notes"], changed: [], removed: [] }],
		]);
		await until(() => one.label.value === "S1 v2" && two.label.value === "S2 v2" && failed.label.value === "S3 v2");
		expect(plugins.state.value.dirty).toEqual([]);
		for (const ref of [one, two, failed, control]) ref.release();
	});

	// ERNDL-1293 (decision 10 of ERNDL-1061): the rollout retried the failed addresses, which ended a stop's suspension.
	it("recovers a failed address without ending a stop's suspension: it stays stopped until retry", async () => {
		const { server, workers, plugins, behaviours, starts } = await fleet();
		behaviours.set("S1", { exit: 3 });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		await workers.stop(Session({ id: "S1" }), context);
		behaviours.delete("S1");
		const result = await plugins.rollout([workers.step("workers")], await plugins.build([], context), context);
		expect(result.steps[0]!.hosts).toEqual([]);
		expect(stateOf(workers.state.value, "S1")).toBeUndefined();
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(starts).toEqual(["session|S1"]);
		expect(notes.state.value).toMatchObject({ cause: { error: { message: "session|S1: suspended" } } });
		await workers.retry(Session({ id: "S1" }), context);
		await until(() => notes.state.value.kind === "live");
		expect(starts).toEqual(["session|S1", "session|S1"]);
		notes.release();
	});

	it("lists a worker stopped cleanly during it as stopped and one that crashed with its error (it stays dirty)", async () => {
		const { server, workers, plugins, label } = await fleet();
		const one = await server.get(Notes, { id: "S1" }, context);
		const control = await server.get(Control, { id: "S2" }, context);
		await label("v2");
		await until(() => plugins.state.value.dirty.includes("notes"));
		const built = await plugins.build(plugins.state.value.dirty, context);
		// Both workers block their event loops: their reloads wait; S1 is stopped meanwhile, S2 crashes before reading it.
		const first = await server.get(Control, { id: "S1" }, context);
		await first.block(400, context);
		await control.blockThenCrash(400, context);
		// Their event loops are blocked once their timers ran.
		await new Promise((resolve) => setTimeout(resolve, 50));
		const rolling = plugins.rollout([workers.step("workers")], built, context);
		await new Promise((resolve) => setTimeout(resolve, 50));
		const stopped = workers.stop(Session({ id: "S1" }), context);
		const result = await rolling;
		await stopped;
		expect(listed(result.steps[0]!.hosts).sort()).toEqual([
			["session|S1", "stopped"],
			["session|S2", "worker: its link is gone"],
		]);
		expect(plugins.state.value.dirty).toEqual(["notes"]);
		for (const ref of [one, first, control]) ref.release();
	});

	it("a worker starting during it gets the new set: a start after the rollout loads it", async () => {
		const { server, workers, plugins, label } = await fleet();
		await label("v2");
		await until(() => plugins.state.value.dirty.includes("notes"));
		await plugins.rollout(
			[workers.step("workers")],
			await plugins.build(plugins.state.value.dirty, context),
			context,
		);
		const notes = await server.get(Notes, { id: "S9" }, context);
		expect(notes.label.value).toBe("S9 v2");
		notes.release();
	});

	it("an aborted wait lists the worker aborted; its late reply keeps the child's slot until it arrives", async () => {
		const { server, workers, plugins, label } = await fleet();
		const control = await server.get(Control, { id: "S1" }, context);
		const notes = await server.get(Notes, { id: "S1" }, context);
		await label("v2");
		await until(() => plugins.state.value.dirty.includes("notes"));
		const built = await plugins.build(plugins.state.value.dirty, context);
		await control.block(300, context);
		await new Promise((resolve) => setTimeout(resolve, 50));
		const abort = new AbortController();
		const step = workers.step("workers");
		const waited = plugins.rollout([step], built, withAbortSignal(abort.signal, context));
		setTimeout(() => abort.abort(new Error("stop waiting")), 50);
		const first = await waited;
		expect(listed(first.steps[0]!.hosts)).toEqual([["session|S1", "stop waiting"]]);
		expect(plugins.state.value.dirty).toEqual(["notes"]);
		await label("v3");
		await until(() => plugins.state.value.dirty.includes("notes"));
		const next = await plugins.rollout([step], await plugins.build(plugins.state.value.dirty, context), context);
		expect(listed(next.steps[0]!.hosts)).toEqual([["session|S1", { added: [], changed: ["notes"], removed: [] }]]);
		await until(() => notes.label.value === "S1 v3");
		control.release();
		notes.release();
	});
});

/** A worker plugin `tags` serving `test.tags` with the label of its `label.ts` (written as `label`). */
const tagsPlugin = (label: string) => ({
	"worker.ts": [
		'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
		'import { label } from "./label.ts";',
		'const Tags = local("test.tags", { version: 1, params: {}, members: { label: str() } });',
		"export default defineFacet((host) => host.serve(Tags, () => ({ label: constant(label) })));",
	].join("\n"),
	"label.ts": label,
});

/** A third object the workers serve at a session: `test.extra`. */
const Extra = remote("test.extra", {
	version: 1,
	params: { id: str() },
	hostAddress: ({ id }) => Session({ id }),
	state: { label: str() },
});

/** A worker plugin `extra` serving `Extra`. */
const EXTRA = {
	"worker.ts": [
		'import { constant, defineFacet, hostKind, remote, str } from "@earendil-works/chord";',
		'const Session = hostKind("session", { id: str() });',
		'const Extra = remote("test.extra", { version: 1, params: { id: str() }, hostAddress: ({ id }) => Session({ id }), state: { label: str() } });',
		'export default defineFacet((host) => host.serve(Extra, () => ({ label: constant("extra") })));',
	].join("\n"),
};

/** A worker plugin `broken` whose facet's setup throws: its host leaves it out. */
const BROKEN = {
	"worker.ts": [
		'import { defineFacet } from "@earendil-works/chord";',
		'export default defineFacet(() => { throw new Error("setup failed"); });',
	].join("\n"),
};

/** The hosts a rollout of `plugins`' changes (an apply of the workers step) listed, each with its kind. */
async function applied(plugins: Fleet["plugins"], workers: Fleet["workers"]): Promise<[string, string][]> {
	const result = await plugins.apply([workers.step("workers")], context);
	return result.steps[0]!.hosts.map((host) => [host.host, host.kind]);
}

/** The plugins that failed in a rollout's one entry, or its kind when it is no report. */
function failedIn(hosts: readonly RolloutHost[]): unknown {
	const [entry] = hosts;
	return entry?.kind === "reloaded" ? entry.report.failed.map(({ plugin }) => plugin) : entry?.kind;
}

// ERNDL-1296 (ERNDL-1196, D110): the component guessed what a worker ran from the set its start or its last reload
// without failures carried (`shipped`); a worker now says what it runs (`PluginRuntime.runs`) with `ready`, `reloaded`
// and `reload_failed`, and each rollout decides at the worker's turn.
describe("what a worker runs decides what a rollout ships", () => {
	// ERNDL-1296 round 1 (Opus M1, R1; D144): the rollout waited for a starting worker's `ready`, which nothing bounds
	// once it connected, so an apply behind a hung start never ended.
	it("an unchanged set ships nothing, to a running worker and to one still starting, decided from its start message without waiting for its ready", async () => {
		const { server, workers, plugins, behaviours } = await fleet();
		const running = await server.get(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "running");
		behaviours.set("S2", { hang: true });
		const hung = server.hold(Notes, { id: "S2" }, context);
		await until(() => stateOf(workers.state.value, "S2")?.incarnation !== undefined);
		expect(await applied(plugins, workers)).toEqual([]);
		expect(stateOf(workers.state.value, "S2")?.status).toBe("starting");
		running.release();
		hung.release();
	});

	// D144: a starting worker whose start set is not the rollout's gets the reload at once; it applies it after `ready`.
	it("a changed set ships to a worker still starting at once, decided from its start message; it applies it once ready", async () => {
		const { server, workers, plugins, behaviours, label } = await fleet();
		// The child starts its load (and sends its start message, which the rollout decides from) once the apply began:
		// it is starting until then.
		const load = join(await gateDir(), "load");
		behaviours.set("S1", { loadAfter: load });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.incarnation !== undefined);
		await label("v2");
		await until(() => plugins.state.value.dirty.length > 0);
		const applying = plugins.apply([workers.step("workers")], context);
		expect(stateOf(workers.state.value, "S1")?.status).toBe("starting");
		await writeFile(load, "");
		expect(listed((await applying).steps[0]!.hosts)).toEqual([
			["session|S1", { added: [], changed: ["notes"], removed: [] }],
		]);
		await until(() => notes.state.value.kind === "live" && notes.label.value === "S1 v2");
		notes.release();
	});

	// ERNDL-1296 round 2 (Opus R4; D164): a turn took a start set not recorded yet for "the start reads the newest", but
	// the start's read may hold the older set; the worker kept old code and the dirty mark cleared.
	it("a rollout whose turn comes while the start's read of its set is in flight waits for its start and ships", async () => {
		const { server, workers, plugins, label } = await fleet();
		const read = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const scripts = plugins.scripts.bind(plugins);
		let first = true;
		// The window stretched: the first read takes the set, then waits.
		plugins.scripts = async (kind, readContext) => {
			const set = await scripts(kind, readContext);
			if (first) {
				first = false;
				read.resolve();
				await gate.promise;
			}
			return set;
		};
		const notes = server.hold(Notes, { id: "S1" }, context);
		await read.promise;
		await label("v2");
		await until(() => plugins.state.value.dirty.length > 0);
		const applying = plugins.apply([workers.step("workers")], context);
		await new Promise((resolve) => setTimeout(resolve, 200));
		gate.resolve();
		expect(listed((await applying).steps[0]!.hosts)).toEqual([
			["session|S1", { added: [], changed: ["notes"], removed: [] }],
		]);
		await until(() => notes.state.value.kind === "live" && notes.label.value === "S1 v2");
		expect(plugins.state.value.dirty).toEqual([]);
		notes.release();
	});

	// ERNDL-1296 round 2 (Astra 3; D164): before `ready` a set with a failed build never equalled the start set, so an
	// unchanged rollout waited for a starting worker's `ready`.
	it("an unchanged set with a failed build ships nothing to a worker still starting; a new failed build ships", async () => {
		const { server, workers, plugins, behaviours, root } = await fleet();
		await writeFile(join(root, "notes", "label.ts"), "export const = ;\n");
		const broken = await plugins.build(["notes"], context);
		expect(broken.facets[0]?.kind).toBe("failed");
		await plugins.rollout([workers.step("broken")], broken, context);
		behaviours.set("S1", { hang: true });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.incarnation !== undefined);
		// A deadline makes a wait for `ready` (which never comes) show as its entry.
		const deadline = () => withAbortSignal(AbortSignal.timeout(300), context);
		const unchanged = await plugins.rollout(
			[workers.step("unchanged")],
			await plugins.build([], context),
			deadline(),
		);
		expect(unchanged.steps[0]!.hosts).toEqual([]);
		await writeFile(join(root, "notes", "label.ts"), "export const label = ;\n");
		const rebuilt = await plugins.build(["notes"], context);
		expect(rebuilt.facets[0]?.kind).toBe("failed");
		const shipped = await plugins.rollout([workers.step("rebuilt")], rebuilt, deadline());
		expect(shipped.steps[0]!.hosts).toMatchObject([
			{ kind: "failed", host: "session|S1", error: { name: "TimeoutError" } },
		]);
		notes.release();
	});

	// ERNDL-1296 round 1 (Opus S1, R2): nothing pinned that a rollout decides at its turn, not when it is queued.
	it("decides at the worker's turn: a rollout back to the running set, queued behind one shipping another, still ships", async () => {
		const { server, workers, plugins, label } = await fleet();
		const notes = await server.get(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "running");
		await label("v2");
		const v2 = await plugins.build(["notes"], context);
		await label("v1");
		const v1 = await plugins.build(["notes"], context);
		const [first, second] = await Promise.all([
			plugins.rollout([workers.step("v2")], v2, context),
			plugins.rollout([workers.step("v1")], v1, context),
		]);
		const kinds = (hosts: readonly RolloutHost[]) => hosts.map((host) => [host.host, host.kind]);
		expect([kinds(first.steps[0]!.hosts), kinds(second.steps[0]!.hosts)]).toEqual([
			[["session|S1", "reloaded"]],
			[["session|S1", "reloaded"]],
		]);
		await until(() => notes.label.value === "S1 v1");
		notes.release();
	});

	it("after a start in part the same set ships again (the failed plugin tried again), a set without it ships nothing, the empty set ships", async () => {
		const { server, workers, plugins, root } = await fleet({ plugins: { broken: BROKEN } });
		const notes = await server.get(Notes, { id: "S1" }, context);
		// Decided from what it says it runs once it is ready (before, from its start message: D144).
		await until(() => stateOf(workers.state.value, "S1")?.status === "running");
		const again = await plugins.apply([workers.step("workers")], context);
		expect(failedIn(again.steps[0]!.hosts)).toEqual(["broken"]);
		await rm(join(root, "broken"), { recursive: true });
		await until(() => plugins.state.value.set);
		expect(await applied(plugins, workers)).toEqual([]);
		notes.release();
		await rm(join(root, "notes"), { recursive: true });
		await until(() => plugins.state.value.set);
		expect(await applied(plugins, workers)).toEqual([["session|S1", "reloaded"]]);
	});

	it("after a reload in part a rollout back to the earlier set ships it (the partial-failure rollback)", async () => {
		const { server, workers, plugins, root, label } = await fleet({
			plugins: { tags: tagsPlugin('export const label = "t1";\n') },
		});
		const notes = await server.get(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "running");
		await label("v2");
		await writeFile(join(root, "tags", "label.ts"), 'throw new Error("evaluation failed");\n');
		await until(() => plugins.state.value.dirty.length === 2);
		const partly = await plugins.apply([workers.step("workers")], context);
		expect(failedIn(partly.steps[0]!.hosts)).toEqual(["tags"]);
		await until(() => notes.label.value === "S1 v2");
		// Back to the earlier set: the worker runs notes v2 and tags t1, which is not it.
		await label("v1");
		await writeFile(join(root, "tags", "label.ts"), 'export const label = "t1";\n');
		await until(() => plugins.state.value.dirty.length === 2);
		expect(await applied(plugins, workers)).toEqual([["session|S1", "reloaded"]]);
		await until(() => notes.label.value === "S1 v1");
		notes.release();
	});

	it("after a reload that threw (rejectReload) the worker still runs the earlier set: back to it ships nothing, the new set ships again", async () => {
		const { server, workers, plugins, behaviours, label } = await fleet();
		behaviours.set("S1", { rejectReload: true });
		const notes = await server.get(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "running");
		await label("v2");
		await until(() => plugins.state.value.dirty.length > 0);
		const rejected = await plugins.apply([workers.step("workers")], context);
		expect(rejected.steps[0]!.hosts).toMatchObject([
			{ kind: "failed", host: "session|S1", error: { message: "reload rejected" } },
		]);
		await label("v1");
		await until(() => plugins.state.value.dirty.length > 0);
		expect(await applied(plugins, workers)).toEqual([]);
		await label("v2");
		await until(() => plugins.state.value.dirty.length > 0);
		expect(await applied(plugins, workers)).toEqual([["session|S1", "failed"]]);
		expect(notes.label.value).toBe("S1 v1");
		notes.release();
	});

	it("a child that loses its link before ready ends its reload's turn at the loss, not at its exit; a retried address keeps its start's error", async () => {
		const { server, workers, plugins, behaviours, label } = await fleet();
		behaviours.set("S1", { disconnectBeforeConnect: true });
		const lost = server.hold(Notes, { id: "S1" }, context);
		behaviours.set("S2", { exit: 3 });
		const failed = server.hold(Notes, { id: "S2" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "starting");
		await until(() => stateOf(workers.state.value, "S2")?.status === "failed");
		await label("v2");
		await until(() => plugins.state.value.dirty.length > 0);
		const result = await plugins.apply([workers.step("workers")], context);
		const byHost = new Map(result.steps[0]!.hosts.map((host) => [host.host, host]));
		expect(byHost.get("session|S1")).toMatchObject({
			kind: "failed",
			error: { message: "worker: its link is gone" },
		});
		// Settled at the loss: the child is still there (its exit comes after the grace).
		expect(stateOf(workers.state.value, "S1")?.status).toBe("starting");
		expect(byHost.get("session|S2")).toMatchObject({ kind: "failed", error: { message: "worker failed to start" } });
		lost.release();
		failed.release();
	});

	// ERNDL-1296 round 1 (Opus S2, R3; D110 Q3): `ready` rejects only at the exit, so a retried start that connected and
	// died before `ready` keeps its start's error (rejecting `ready` at the loss would list "its link is gone").
	it("a retried start that connected and was killed before ready keeps 'worker failed to start'", async () => {
		const { server, workers, plugins, behaviours, label } = await fleet();
		behaviours.set("S1", { exit: 3 });
		const held = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		behaviours.set("S1", { hang: true });
		await label("v2");
		await until(() => plugins.state.value.dirty.length > 0);
		const applying = plugins.apply([workers.step("workers")], context);
		await until(() => stateOf(workers.state.value, "S1")?.incarnation !== undefined);
		process.kill(stateOf(workers.state.value, "S1")!.pid!, "SIGKILL");
		expect((await applying).steps[0]!.hosts).toMatchObject([
			{ kind: "failed", host: "session|S1", error: { message: "worker failed to start" } },
		]);
		held.release();
	});

	// ERNDL-1296 round 1 (Astra 2): the server dropping a retried start's link before `ready` (the heartbeat) recorded no
	// public error, and its shutdown then made the exit read "worker exited (code 0)".
	it("a retried start whose link the heartbeat closes before ready keeps 'worker failed to start'", async () => {
		shortGrace();
		const { server, workers, plugins, behaviours } = await fleet({
			heartbeat: { ping: 100, close: 300 },
			plugins: {
				slow: {
					"worker.ts": [
						'import { defineFacet } from "@earendil-works/chord";',
						"export default defineFacet(() => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500); });",
					].join("\n"),
				},
			},
		});
		behaviours.set("S1", { exit: 3 });
		const held = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		behaviours.set("S1", { loadMs: 300 });
		const result = await plugins.apply([workers.step("retry")], context);
		expect(result.steps[0]!.hosts).toMatchObject([
			{ kind: "failed", host: "session|S1", error: { message: "worker failed to start" } },
		]);
		held.release();
	});
});

// ERNDL-1296 round 1 (Astra 1; D150, D151): a rollout's recovered start read the set at its fork, so a later rollout
// that found it before its fork shipped nothing, cleared its dirty mark, and its set was reported as the first one's.
describe("a start a rollout recovers loads that rollout's set; later rollouts ship after it", () => {
	/** A fleet whose first start fails and whose second waits for `open()` in the app's start hook. */
	async function recovering() {
		const gate = Promise.withResolvers<void>();
		let attempts = 0;
		const fleeted = await fleet({
			start: async () => {
				attempts++;
				if (attempts === 1) throw new Error("the first start fails");
				await gate.promise;
				return {};
			},
		});
		const held = fleeted.server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(fleeted.workers.state.value, "S1")?.status === "failed");
		return { ...fleeted, held, attempts: () => attempts, open: () => gate.resolve() };
	}

	/** Each host of a rollout's step: a load or reload as its failed plugins, else its kind. */
	const outcomes = (result: { readonly steps: readonly { readonly hosts: readonly RolloutHost[] }[] }) =>
		result.steps[0]!.hosts.map((host) => [
			host.host,
			host.kind === "reloaded" ? host.report.failed.map(({ plugin }) => plugin) : host.kind,
		]);

	it("each concurrent rollout reports its own set: the recovered start loads the first, the second ships after its fork and keeps its dirty mark", async () => {
		const { workers, plugins, root, held, attempts, open } = await recovering();
		const first = plugins.rollout([workers.step("good")], await plugins.build([], context), context);
		await until(() => attempts() === 2);
		await writeFile(join(root, "notes", "label.ts"), 'throw new Error("evaluation failed");\n');
		await until(() => plugins.state.value.dirty.includes("notes"));
		const second = plugins.rollout([workers.step("bad")], await plugins.build(["notes"], context), context);
		open();
		const [a, b] = await Promise.all([first, second]);
		expect({ a: outcomes(a), b: outcomes(b), dirty: plugins.state.value.dirty }).toEqual({
			a: [["session|S1", []]],
			b: [["session|S1", ["notes"]]],
			dirty: ["notes"],
		});
		held.release();
	});

	it("a later rollout of the same set lists nothing; the recovered start is listed once, by the rollout that recovered it", async () => {
		const { workers, plugins, held, attempts, open } = await recovering();
		const first = plugins.rollout([workers.step("first")], await plugins.build([], context), context);
		await until(() => attempts() === 2);
		const second = plugins.rollout([workers.step("second")], await plugins.build([], context), context);
		open();
		const [a, b] = await Promise.all([first, second]);
		expect([outcomes(a), outcomes(b)]).toEqual([[["session|S1", []]], []]);
		held.release();
	});

	// ERNDL-1296 round 2 (Astra 1; D164): a rollout arriving before the recovered start's fork waited for `started`
	// before taking its turn, so one arriving after the fork went first; the worker ended on the older set.
	it("rollouts arriving before and after the recovered start's fork take their turns in the order they arrived", async () => {
		const gate = Promise.withResolvers<void>();
		let attempts = 0;
		const { server, workers, plugins, label } = await fleet({
			start: async () => {
				attempts++;
				if (attempts === 1) throw new Error("the first start fails");
				await gate.promise;
				return { connectMs: 500 };
			},
		});
		const held = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		const first = plugins.rollout([workers.step("A")], await plugins.build([], context), context);
		await until(() => attempts === 2);
		await label("v2");
		const v2 = await plugins.build(["notes"], context);
		await label("v3");
		const v3 = await plugins.build(["notes"], context);
		const second = plugins.rollout([workers.step("B")], v2, context);
		await until(() => plugins.current("worker")?.[0]?.built === v2.facets[0]);
		gate.resolve();
		await until(() => stateOf(workers.state.value, "S1")?.status === "starting");
		const third = plugins.rollout([workers.step("C")], v3, context);
		const results = await Promise.all([first, second, third]);
		expect(results.map((result) => outcomes(result))).toEqual([
			[["session|S1", []]],
			[["session|S1", []]],
			[["session|S1", []]],
		]);
		const notes = await server.get(Notes, { id: "S1" }, context);
		expect([notes.label.value, plugins.state.value.dirty]).toEqual(["S1 v3", []]);
		notes.release();
		held.release();
	});

	// ERNDL-1296 round 2 (Astra 2; D164): a rollout run from the published `failed` while the failing start still
	// unwound joined that start and cleared the failure; the route ignored the recovery and the held address was lost.
	// It also pins that the route settles a rejected resolve with no await before it (the rollout's recovery is
	// registered behind it).
	// ERNDL-1296 round 3 (Astra; D164): a new hold of the failed address made the route resolve it, the component
	// rejected that at once (no start), and a rollout in the same tick recovered while the rejection unwound: the route
	// ignored the recovery, the failure was cleared and the held address lost. Pins the route's order too.
	it("a rollout recovers the held address when a new hold of it arrives in the same tick", async () => {
		let attempts = 0;
		const { server, workers, plugins, label } = await fleet({
			start: async () => {
				attempts++;
				if (attempts === 1) throw new Error("the first start fails");
				return {};
			},
		});
		const held = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		await label("fixed");
		await until(() => plugins.state.value.dirty.includes("notes"));
		const built = await plugins.build(["notes"], context);
		const applying = plugins.rollout([workers.step("recover")], built, context);
		const control = server.hold(Control, { id: "S1" }, context);
		const result = await applying;
		await until(() => held.state.value.kind === "live");
		expect({
			hosts: outcomes(result),
			attempts,
			state: stateOf(workers.state.value, "S1")?.status,
			dirty: plugins.state.value.dirty,
		}).toEqual({ hosts: [["session|S1", []]], attempts: 2, state: "running", dirty: [] });
		control.release();
		held.release();
	});

	// ERNDL-1296 round 4 (Astra; D176): a second new hold one microtask after the first started its own resolve before
	// the recovery waiting on the first hold's rejection ran; the recovery cleared the failure during it and the address
	// was lost. A failed address's resolve now throws at once, so no rejection unwinds for a recovery to land in. With a
	// later rollout too, which must come after the first one's set.
	it.each([
		["alone", false],
		["followed by a later rollout", true],
	])(
		"a rollout recovers the held address when two new holds of it arrive a microtask apart (%s)",
		async (_case, later) => {
			let attempts = 0;
			const { server, workers, plugins, label } = await fleet({
				plugins: { extra: EXTRA },
				start: async () => {
					attempts++;
					if (attempts === 1) throw new Error("the first start fails");
					return {};
				},
			});
			const notes = server.hold(Notes, { id: "S1" }, context);
			await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
			await label("fixed");
			await until(() => plugins.state.value.dirty.includes("notes"));
			const fixed = await plugins.build(["notes"], context);
			if (later) await label("latest");
			const latest = later ? await plugins.build(["notes"], context) : fixed;
			const first = plugins.rollout([workers.step("recover")], fixed, context);
			const control = server.hold(Control, { id: "S1" }, context);
			const arriving = Promise.resolve().then(() => server.hold(Extra, { id: "S1" }, context));
			const second = later ? plugins.rollout([workers.step("next")], latest, context) : undefined;
			const extra = await arriving;
			const results = [await first, ...(second === undefined ? [] : [await second])];
			const unchanged = await plugins.rollout(
				[workers.step("unchanged")],
				await plugins.build([], context),
				context,
			);
			expect({
				listed: results.map((result) => outcomes(result)),
				unchanged: unchanged.steps[0]!.hosts,
				attempts,
				state: stateOf(workers.state.value, "S1")?.status,
				dirty: plugins.state.value.dirty,
			}).toEqual({
				listed: results.map(() => [["session|S1", []]]),
				unchanged: [],
				attempts: 2,
				state: "running",
				dirty: [],
			});
			await until(() => notes.state.value.kind === "live" && extra.state.value.kind === "live");
			expect(notes.label.value).toBe(later ? "S1 latest" : "S1 fixed");
			for (const ref of [extra, control, notes]) ref.release();
		},
	);

	it("a rollout started by the published failure recovers the held address with a new start once the failing one settled", async () => {
		let attempts = 0;
		const { server, workers, plugins } = await fleet({
			start: async () => {
				attempts++;
				if (attempts === 1) throw new Error("the first start fails");
				return {};
			},
		});
		const built = await plugins.build([], context);
		const watch = await workers.state.watch(context);
		const rolled = Promise.withResolvers<Awaited<ReturnType<typeof plugins.rollout>>>();
		let seen = false;
		watch.start(async (event) => {
			const state = event.kind === "value" ? stateOf(event.value, "S1") : undefined;
			if (seen || state?.status !== "failed") return;
			seen = true;
			rolled.resolve(await plugins.rollout([workers.step("recover")], built, context));
		});
		const held = server.hold(Notes, { id: "S1" }, context);
		const result = await rolled.promise;
		expect({ hosts: outcomes(result), attempts, state: stateOf(workers.state.value, "S1")?.status }).toEqual({
			hosts: [["session|S1", []]],
			attempts: 2,
			state: "running",
		});
		await watch.stop();
		held.release();
	});

	it("a recovered start hanging in the app's start hook fails at the start timer (60 s), and a later rollout behind it ends then", async () => {
		const { workers, plugins, held, attempts, errors } = await recovering();
		const good = await plugins.build([], context);
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			const first = plugins.rollout([workers.step("first")], good, context);
			await waitFor(() => expect(attempts()).toBe(2));
			let settled = false;
			const second = plugins.rollout([workers.step("second")], good, context).finally(() => {
				settled = true;
			});
			await vi.advanceTimersByTimeAsync(59_000);
			expect(settled).toBe(false);
			await vi.advanceTimersByTimeAsync(1_000);
			const [a, b] = await Promise.all([first, second]);
			const failed = [["session|S1", "failed"]];
			expect([outcomes(a), outcomes(b)]).toEqual([failed, failed]);
			expect([...a.steps[0]!.hosts, ...b.steps[0]!.hosts]).toMatchObject([
				{ error: { message: "worker failed to start" } },
				{ error: { message: "worker failed to start" } },
			]);
			expect(stateOf(workers.state.value, "S1")?.error?.message).toBe("worker failed to start");
			expect(errors.findLast(({ kind }) => kind === "worker_failed")).toMatchObject({
				error: { message: expect.stringContaining("did not start within 60 s") },
			});
		} finally {
			vi.useRealTimers();
		}
		held.release();
	});
});

describe("GC", () => {
	// Real forks are costly (100 took the suite from 103 s to 700 s on one CPU at 1,000): 100 here; the 1,000 failed and
	// retried addresses below cover the per-address records and suspensions at scale.
	// ERNDL-1296 round 3 (Fable, Astra): a starting worker kept its start message's whole builds (sources included)
	// until `ready`; it keeps only their digests and failed builds.
	it("a build a rollout replaced is collectable while a worker that started with it is still starting", async () => {
		const { server, workers, plugins, behaviours, label } = await fleet();
		const replaced = new WeakRef(plugins.current("worker")![0]!.built);
		behaviours.set("S1", { hang: true });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.incarnation !== undefined);
		await label("v2");
		const built = await plugins.build(["notes"], context);
		// The reload waits for a `ready` that never comes: the deadline ends the wait.
		await plugins.rollout([workers.step("v2")], built, withAbortSignal(AbortSignal.timeout(100), context));
		expect(plugins.current("worker")![0]!.built).toBe(built.facets[0]);
		await expectCollected(replaced);
		notes.release();
	});

	it("100 addresses started and stopped leave no state, no record, no suspension (Astra, Sol)", async () => {
		const refs: WeakRef<object>[] = [];
		const { server, workers } = await fleet({
			start: async (address) => {
				refs.push(new WeakRef(address));
				return {};
			},
		});
		// Twenty at a time: each a real fork, start, hold, stop and exit.
		for (let batch = 0; batch < 5; batch++) {
			await Promise.all(
				Array.from({ length: 20 }, async (_, index) => {
					const id = `R${batch * 20 + index}`;
					const notes = await server.get(Notes, { id }, context);
					notes.release();
					await workers.stop(Session({ id }), context);
				}),
			);
		}
		expect(workers.state.value).toEqual({});
		await expectCollected(...refs);
	});

	it("1,000 failed and retried addresses leave no state, no record and no suspension", async () => {
		const refs: WeakRef<object>[] = [];
		const { server, workers } = await fleet({
			start: async (address) => {
				refs.push(new WeakRef(address));
				throw new Error("no worker");
			},
		});
		for (let i = 0; i < 1_000; i++) {
			const id = `A${i}`;
			const ref = server.hold(Notes, { id }, context);
			await until(() => ref.state.value.kind === "failed");
			ref.release();
			await workers.stop(Session({ id }), context);
			await workers.retry(Session({ id }), context);
		}
		expect(workers.state.value).toEqual({});
		await expectCollected(...refs.slice(0, 50));
	});
});

describe("fix round 2", () => {
	// Astra's recheck R3: a throwing `principal(address)` reached the guest with its message, the child left starting.
	it("a throwing principal hook fails the start with the public message; the error stays private", async () => {
		const { server, workers, errors } = await fleet({
			principal: () => {
				throw new Error("secret token=sk-1 at /home/owner/private");
			},
		});
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => notes.state.value.kind === "failed");
		expect(JSON.stringify(notes.state.value)).not.toContain("secret");
		expect(notes.state.value).toMatchObject({
			kind: "failed",
			cause: { error: { message: "worker failed to start" } },
		});
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		expect(stateOf(workers.state.value, "S1")).toMatchObject({ error: { message: "worker failed to start" } });
		// Opus's second recheck: the component's own kill of a failed start is no `worker_exited`.
		await until(() => errors.length > 0);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(errors).toMatchObject([
			{ kind: "worker_failed", address: "session|S1", error: { message: expect.stringContaining("secret") } },
		]);
		notes.release();
	});

	it("a throwing authorize refuses the hold (forbidden); the error stays private, reported authorize_failed", async () => {
		const { server, errors, starts } = await fleet({
			authorize: () => {
				throw new Error("secret lookup");
			},
		});
		const remote = createHost<TestPrincipal>({ onError: () => {} });
		const [up, down] = memoryLinkPair();
		server.accept(up, { principal: { kind: "guest", id: "g" } }, context);
		remote.connect(down, { principal: { kind: "server" } }, context);
		await remote.load([], context);
		const notes = remote.hold(Notes, { id: "S1" }, context);
		await until(() => notes.state.value.kind !== "loading");
		expect(JSON.stringify(notes.state.value)).not.toContain("secret");
		expect(notes.state.value).toMatchObject({ kind: "failed", cause: { error: { code: "forbidden" } } });
		expect([errors, starts]).toMatchObject([[{ kind: "authorize_failed", address: "session|S1" }], []]);
		notes.release();
		await remote.close(context);
	});
});

describe("fix round 1", () => {
	it("close during a forked start that never connects returns at once, no failure (Opus F1)", async () => {
		const { server, workers, behaviours, errors } = await fleet();
		behaviours.set("S1", { connect: false });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "starting");
		const started = Date.now();
		await workers.close(context);
		expect(Date.now() - started).toBeLessThan(5_000);
		expect(errors).toEqual([]);
		notes.release();
	});

	it("close during an app's start that ignores its signal returns at once; nothing forks after it (Sol)", async () => {
		let forked = false;
		const { server, workers, errors } = await fleet({ start: () => new Promise<never>(() => {}) });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await new Promise((resolve) => setTimeout(resolve, 50));
		await workers.close(context);
		forked = stateOf(workers.state.value, "S1") !== undefined;
		expect([forked, errors]).toEqual([false, []]);
		notes.release();
	});

	it("a stop during the worker's startup is a stop: its closers run, nothing fails (Astra)", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chord-workers-log-"));
		const { server, workers, behaviours, errors } = await fleet();
		behaviours.set("S1", { loadMs: 5_000, closeMs: 200, log: join(dir, "log") });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1") !== undefined);
		await new Promise((resolve) => setTimeout(resolve, 300));
		await workers.stop(Session({ id: "S1" }), context);
		expect(errors).toEqual([]);
		expect(await readFile(join(dir, "log"), "utf8")).toBe("store\nhost\n");
		notes.release();
		await rm(dir, { recursive: true, force: true });
	});

	it("a reload queued behind one the child never answers settles when the child exits (Astra)", async () => {
		const { server, workers, plugins, label } = await fleet();
		const control = await server.get(Control, { id: "S1" }, context);
		await label("v2");
		await until(() => plugins.state.value.dirty.length > 0);
		const built = await plugins.build(plugins.state.value.dirty, context);
		await control.blockThenCrash(600, context);
		await new Promise((resolve) => setTimeout(resolve, 50));
		const first = plugins.rollout([workers.step("one")], built, context);
		await new Promise((resolve) => setTimeout(resolve, 50));
		const second = plugins.rollout([workers.step("two")], built, context);
		const outcomes = await Promise.all([first, second]);
		expect(outcomes.map((result) => listed(result.steps[0]!.hosts))).toEqual([
			[["session|S1", "worker: its link is gone"]],
			[["session|S1", "worker: its link is gone"]],
		]);
		control.release();
	});

	it("a plugin whose evaluation failed is shipped again by the next rollout and stays dirty (Astra)", async () => {
		const { server, workers, plugins, root } = await fleet();
		const notes = await server.get(Notes, { id: "S1" }, context);
		await writeFile(
			join(root, "notes", "label.ts"),
			'throw new Error("evaluation failed");\nexport const label = "v2";\n',
		);
		await until(() => plugins.state.value.dirty.length > 0);
		const built = await plugins.build(plugins.state.value.dirty, context);
		const failed = (result: { steps: readonly { hosts: readonly RolloutHost[] }[] }) => {
			const [entry] = result.steps[0]!.hosts;
			return entry !== undefined && entry.kind === "reloaded"
				? entry.report.failed.map(({ plugin }) => plugin)
				: entry;
		};
		expect(failed(await plugins.rollout([workers.step("one")], built, context))).toEqual(["notes"]);
		expect(failed(await plugins.rollout([workers.step("two")], built, context))).toEqual(["notes"]);
		expect(plugins.state.value.dirty).toEqual(["notes"]);
		expect(notes.label.value).toBe("S1 v1");
		notes.release();
	});

	it("two rollouts started together each ship their own build; the later one stays (Astra)", async () => {
		const { server, workers, plugins, label } = await fleet();
		const notes = await server.get(Notes, { id: "S1" }, context);
		await label("v2");
		const v2 = await plugins.build(["notes"], context);
		await label("v3");
		const v3 = await plugins.build(["notes"], context);
		const results = await Promise.all([
			plugins.rollout([workers.step("v2")], v2, context),
			plugins.rollout([workers.step("v3")], v3, context),
		]);
		for (const result of results) {
			expect(listed(result.steps[0]!.hosts)).toEqual([
				["session|S1", { added: [], changed: ["notes"], removed: [] }],
			]);
		}
		await until(() => notes.label.value === "S1 v3");
		notes.release();
	});

	it("reaps a worker that closed its own IPC channel and lives on: killed after the grace, a lost link its holder gets a new worker for (Sol)", async () => {
		shortGrace();
		const { server, workers, behaviours, starts, errors } = await fleet();
		behaviours.set("S1", { disconnectAndBlock: true });
		const notes = await server.get(Notes, { id: "S1" }, context);
		behaviours.delete("S1");
		await until(() => errors.some(({ kind }) => kind === "worker_link_lost"));
		await until(() => starts.length === 2 && notes.state.value.kind === "live");
		expect(stateOf(workers.state.value, "S1")?.status).not.toBe("failed");
		notes.release();
	});

	it("keeps no reload report once consumed: the reload queue settles to nothing (Sol)", async () => {
		const env = await fleet();
		const notes = await env.server.get(Notes, { id: "S1" }, context);
		const report = await (async () => {
			await env.label("v2");
			const built = await env.plugins.build(["notes"], context);
			const result = await env.plugins.rollout([env.workers.step("workers")], built, context);
			const [entry] = result.steps[0]!.hosts;
			if (entry === undefined || entry.kind !== "reloaded") throw new Error("no report");
			return new WeakRef(entry.report);
		})();
		await expectCollected(report);
		notes.release();
	});

	it("keeps a worker's stderr out of the public state: only worker_failed carries its tail (Astra)", async () => {
		const { server, workers, behaviours, errors } = await fleet();
		behaviours.set("S1", { fatal: "boom secret-token-123" });
		const notes = server.hold(Notes, { id: "S1" }, context);
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		expect(JSON.stringify(workers.state.value)).not.toContain("secret");
		expect(JSON.stringify(notes.state.value)).not.toContain("secret");
		const failure = errors.find(({ kind }) => kind === "worker_failed");
		expect(failure).toMatchObject({ stderrTail: expect.stringContaining("secret-token-123") });
		notes.release();
	});
});

describe("a worker's exit (decision \"A worker's exit is published after its link's work ended\")", () => {
	it("a worker that reports and exits in the same turn: its link is closed before its exit is published, no transaction of its reports commits", async () => {
		const published = Promise.withResolvers<void>();
		const log = { received: [] as string[], outcomes: [] as string[] };
		const { server, workers, behaviours } = await fleet({
			// Each report's transaction runs right after the exit was published.
			facets: [{ name: "reports", facet: reporting(log, { before: published.promise }) }],
			onError: (error) => {
				if (error.kind === "worker_exited") published.resolve();
			},
		});
		// The channel outlives the worker: nothing but the component closes its link at the exit.
		behaviours.set("S1", { holdsChannel: true });
		const journal = await server.get(Journal, {}, context);
		const control = await server.get(Control, { id: "S1" }, context);
		// One report whose handler waits when the worker exits, one sent in the turn of the exit.
		await control.report("waiting", context);
		await until(() => log.received.includes("waiting"));
		control.reportAndExit("last", context).catch(() => {});
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		await until(() => log.outcomes.length > 0);
		await new Promise((resolve) => setTimeout(resolve, 200));
		// `last` was handled before the exit and aborted with it, or never handled.
		expect(log.outcomes.filter((outcome) => outcome !== "last unavailable")).toEqual(["waiting unavailable"]);
		expect(journal.lines.value).toEqual([]);
		journal.release();
		control.release();
	});

	it("a commit a report queued in the store before the exit lands before the exit is published; until then the state shows the worker and nothing starts", async () => {
		const store = await memoryStore();
		const log = { received: [] as string[], outcomes: [] as string[] };
		let journal: Awaited<ReturnType<typeof holdJournal>> | undefined;
		let atExit: readonly string[] | undefined;
		const { server, workers, starts, errors } = await fleet({
			store,
			facets: [{ name: "reports", facet: reporting(log, { persist: true }) }],
			onError: (error) => {
				if (error.kind === "worker_exited") atExit = journal?.lines.value;
			},
		});
		const holdJournal = () => server.get(Journal, {}, context);
		journal = await holdJournal();
		const notes = await server.get(Notes, { id: "S1" }, context);
		const control = await server.get(Control, { id: "S1" }, context);
		const running = stateOf(workers.state.value, "S1");
		const held = holdNextCommit(store);
		await control.report("queued", context);
		await held.entered;
		await control.crash(7, context);
		// Its link is closed at its exit: the holder sees that at once.
		await until(() => notes.state.value.kind !== "live" && !alive(running!.pid!));
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(stateOf(workers.state.value, "S1")).toEqual(running);
		expect(errors).toEqual([]);
		expect(starts).toEqual(["session|S1"]);
		held.release();
		await until(() => stateOf(workers.state.value, "S1")?.status === "failed");
		expect(atExit).toEqual(["queued"]);
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(starts).toEqual(["session|S1"]);
		journal.release();
		notes.release();
		control.release();
		await workers.close(context);
		await server.close(context);
		await store.close(context);
	});

	it("a stop resolves once the exit was published, after the commits its worker queued", async () => {
		const store = await memoryStore();
		const log = { received: [] as string[], outcomes: [] as string[] };
		const { server, workers } = await fleet({
			store,
			facets: [{ name: "reports", facet: reporting(log, { persist: true }) }],
		});
		const journal = await server.get(Journal, {}, context);
		const control = await server.get(Control, { id: "S1" }, context);
		const { pid } = stateOf(workers.state.value, "S1")!;
		const held = holdNextCommit(store);
		await control.report("queued", context);
		await held.entered;
		let stopped = false;
		const stop = (workers as Workers<typeof Session>).stop(Session({ id: "S1" }), context).then(() => {
			stopped = true;
		});
		await until(() => !alive(pid!));
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(stopped).toBe(false);
		expect(stateOf(workers.state.value, "S1")?.status).toBe("stopping");
		held.release();
		await stop;
		expect(stateOf(workers.state.value, "S1")).toBeUndefined();
		expect(journal.lines.value).toEqual(["queued"]);
		journal.release();
		control.release();
		await workers.close(context);
		await server.close(context);
		await store.close(context);
	});
});

describe("a worker's incarnation", () => {
	it("is in the state before its first call is handled: a report its startup sends finds it, long before ready", async () => {
		const log = { received: [] as string[], outcomes: [] as string[] };
		let workers: Workers<typeof Session> | undefined;
		const seen = (incarnation: string): string => {
			const state = stateOf(workers?.state.value, "S1");
			return `${state?.status} ${state?.incarnation === incarnation ? "known" : "unknown"}`;
		};
		const env = await fleet({ facets: [{ name: "reports", facet: reporting(log, { seen }) }] });
		workers = env.workers;
		env.behaviours.set("S1", { reportAtStart: "startup" });
		// What the state's watchers are told, as `status known?`.
		const published: string[] = [];
		const watch = await workers.state.watch(context);
		watch.start(async () => {
			const state = stateOf(workers?.state.value, "S1");
			if (state !== undefined) published.push(`${state.status} ${state.incarnation !== undefined}`);
		});
		const control = await env.server.get(Control, { id: "S1" }, context);
		// The startup's call was answered: the worker went on to `ready`.
		await until(() => stateOf(workers?.state.value, "S1")?.status === "running");
		await control.report("later", context);
		await until(() => log.received.length === 2);
		expect(log.received).toEqual(["startup starting known", "later running known"]);
		// Published at the handshake, not only with the next change of the worker's status.
		expect(published).toContain("starting true");
		watch.stop();
		const first = stateOf(workers.state.value, "S1")!.incarnation;
		expect(first).toEqual(expect.any(String));
		// Another run of the worker is another incarnation.
		await control.crash(7, context);
		await until(() => stateOf(workers?.state.value, "S1")?.status === "failed");
		expect(stateOf(workers.state.value, "S1")).not.toHaveProperty("incarnation");
		await workers.retry(Session({ id: "S1" }), context);
		await until(() => stateOf(workers?.state.value, "S1")?.status === "running");
		expect(stateOf(workers.state.value, "S1")!.incarnation).not.toBe(first);
		control.release();
	});
});
