// Tests of the workers component's rollout step (slice 10 §4): the set it ships to running and starting workers,
// decided from what each one runs, and a start a rollout recovers loading that rollout's set.

import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { withAbortSignal } from "../../../src/context/index.ts";
import { remote, str } from "../../../src/contracts/index.ts";
import type { RolloutHost } from "../../../src/node/plugins/index.ts";
import { waitFor } from "../../wait-for.ts";
import { Control } from "../fixtures/workers/control.ts";
import { context, type Fleet, fleet, gateDir, listed, Notes, Session, shortGrace, stateOf, until } from "./support.ts";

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
