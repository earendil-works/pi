// Tests of the workers component (slice 10 §3, §4), its life cycle: starts on demand (the link made at the fork,
// `started` on `connect`), the worker base (an edit after its build runs in no worker; forks without source maps; a
// start waits for the build; a broken entry fails every start; close keeps the files until its workers exited),
// `close`, idle stops and `busy`, a worker's exit published only after its link's work ended, its incarnation in the
// state before its first call is handled, and nothing kept of 1,000 addresses. Failures, `stop` and the rollout step
// are in workers-failures, workers-stop and workers-rollout.test.ts (split so that no one file is the suite's slowest).

import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withAbortSignal } from "../../../src/context/index.ts";
import { arr, local, method, obj, str } from "../../../src/contracts/index.ts";
import { isChordError } from "../../../src/data/index.ts";
import { defineDocument } from "../../../src/documents/index.ts";
import { allow, defineFacet, deny } from "../../../src/host/index.ts";
import type { Workers } from "../../../src/node/workers/index.ts";
import { constant } from "../../../src/state/index.ts";
import { expectCollected, holdNextCommit, memoryStore } from "../../support.ts";
import { Control, Reports } from "../fixtures/workers/control.ts";
import { alive, context, ENTRY, fleet, Notes, Session, stateOf, type TestPrincipal, until } from "./support.ts";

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
