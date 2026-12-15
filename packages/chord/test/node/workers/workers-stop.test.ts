// Tests of the workers component's `stop` (slice 10 §3): its suspension, the per-address queue it shares with starts,
// and a stop meeting a start, a retry, a release or a child's exit at each of their steps.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { describe, expect, it, vi } from "vitest";
import { memoryStore } from "../../support.ts";
import { Control, type WorkerBehaviour } from "../fixtures/workers/control.ts";
import { alive, context, fleet, gateDir, Notes, Session, shortGrace, stateOf, until } from "./support.ts";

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
