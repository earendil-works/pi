// The base's one apply path (`src/applying.ts`), over a stand-in of Chord's apply that runs the steps it is given in
// order and stops at an aborted context, as Chord's does: each apply is recorded with the next number, its hosts'
// outcomes as lines, the server's and the page's reloads taken out of the start failures; a requester aborted before
// the rollout's first step builds nothing and records nothing; one aborted during the rollout gets its abort while the
// rollout runs to its end under the server's own context and is recorded; the server's close ends it.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/chord/context";
import type { AppliedChanges, Built, Plugins, RolloutHost, RolloutStep } from "@earendil-works/chord/plugins";
import { ApplyRecords } from "../src/apply-records.ts";
import { Applying } from "../src/applying.ts";
import { INSTALLED_BASES } from "../src/base-code.ts";
import { PluginFailures } from "../src/plugin-failures.ts";
import { eventually } from "./until.ts";

/** A reload report with `changed` reloaded and `failed` failing. */
const report = (changed: readonly string[], failed: readonly string[] = []) => ({
	plugins: { added: [], changed: [...changed], removed: [] },
	failed: failed.map((plugin) => ({ plugin, error: new Error(`${plugin}.tsx:1:2: broken`) })),
	objects: [],
});

/** A step whose one host `host` reloads with `reloaded`'s report, after `gate` when given. */
function step(name: string, host: string, reloaded: ReturnType<typeof report>, gate?: Promise<void>): RolloutStep {
	return {
		name,
		kinds: [name],
		reload: async () => {
			await gate;
			return { hosts: [{ kind: "reloaded", host, report: reloaded } satisfies RolloutHost] };
		},
	};
}

/**
 * Chord's apply as far as the path relies on it: its turn, then each step in order with a build of `shipped`, stopping
 * at an aborted context; the marks after it name `dirty` (what failed somewhere stays dirty).
 */
function chordApply(turn: Promise<void>, shipped: readonly string[] = [], dirty: readonly string[] = []) {
	const ran: string[] = [];
	const built = { facets: shipped.map((plugin) => ({ plugin })), plugins: {}, removed: [] } as unknown as Built;
	return {
		ran,
		// The marks the path reads once the apply settled.
		state: { value: { dirty, install: [], set: false, base: [] } } as unknown as Plugins["state"],
		apply: async (steps: readonly RolloutStep[], ctx: Context): Promise<AppliedChanges> => {
			await turn;
			const done: AppliedChanges["steps"][number][] = [];
			for (const each of steps) {
				ctx.abortSignal?.throwIfAborted();
				ran.push(each.name);
				done.push({ name: each.name, hosts: (await each.reload(built, ctx)).hosts });
			}
			return { steps: done, stopped: undefined, restartNeeded: ["/p4/src/app.ts"] };
		},
	};
}

let dataDir: string;
let records: ApplyRecords;
let failures: PluginFailures;
let own: ReturnType<typeof withCancel>;

beforeEach(async () => {
	dataDir = await mkdtemp(join(tmpdir(), "p4-applying-"));
	await mkdir(join(dataDir, "server"));
	records = await ApplyRecords.open(dataDir, (error) => assert.fail(String(error)));
	failures = new PluginFailures();
	own = withCancel(context);
});

afterEach(async () => {
	await records.written();
	await rm(dataDir, { recursive: true, force: true });
});

/** The path over `chord`, its workers step waiting for `workers` when given. */
function applying(chord: ReturnType<typeof chordApply>, workers?: Promise<void>): Applying {
	return new Applying(
		{
			plugins: chord,
			bases: INSTALLED_BASES,
			steps: () => ({
				server: step("server", "server", report(["a"])),
				workers: step("workers", "s1", report([]), workers),
				web: step("web", "web", report([], ["c"])),
			}),
			records,
			failures,
		},
		own.context,
	);
}

describe("the one apply path", () => {
	it("records each apply with the next number, its hosts' failures as lines, the server's reloads out of its start failures", async () => {
		failures.serverStarted({ failed: [{ plugin: "a", error: new Error("a: broken") }] });
		const path = applying(chordApply(Promise.resolve()));
		const first = await path.apply(context);
		assert.equal(first.record.seq, 1);
		assert.deepEqual(first.record.steps, [
			{ name: "server", hosts: [{ kind: "reloaded", host: "server", failed: [] }] },
			{ name: "workers", hosts: [{ kind: "reloaded", host: "s1", failed: [] }] },
			{
				name: "web",
				hosts: [{ kind: "reloaded", host: "web", failed: [{ plugin: "c", lines: ["c.tsx:1:2: broken"] }] }],
			},
		]);
		assert.deepEqual(first.record.restartNeeded, ["/p4/src/app.ts"]);
		assert.deepEqual(first.record.comparison, { kind: "compared" });
		// The rollout as Chord gave it, beside the record.
		assert.deepEqual(first.restartNeeded, ["/p4/src/app.ts"]);
		assert.deepEqual(failures.followed.value, [{ host: { kind: "server" }, failed: [] }]);
		assert.equal(records.followed.value, first.record);
		assert.equal((await path.apply(context)).record.seq, 2);
	});

	it("takes a shipped plugin Chord marks clean out of every host, also one whose step reloaded nothing; a dirty one stays", async () => {
		failures.serverStarted({ failed: [{ plugin: "b", error: new Error("b: broken") }] });
		failures.webStarted([{ plugin: "c", lines: ["c.tsx:1:2: broken"] }]);
		failures.worker("s9", { kind: "ready", report: { failed: [{ plugin: "b", error: new Error("b: broken") }] } });
		// `b` and `c` shipped; `c` fails again on the page (so Chord keeps it dirty), `b` set up everywhere, the
		// worker running it already (nothing shipped there).
		await applying(chordApply(Promise.resolve(), ["b", "c"], ["c"])).apply(context);
		assert.deepEqual(
			failures.followed.value.map(({ host, failed }) => ({ host, plugins: failed.map(({ plugin }) => plugin) })),
			[
				{ host: { kind: "server" }, plugins: [] },
				{ host: { kind: "web" }, plugins: ["c"] },
				{ host: { kind: "session", session: "s9" }, plugins: [] },
			],
		);
	});

	it("keeps the failure of a worker that started during the rollout with the shipped bytes and failed them", async () => {
		const workers = Promise.withResolvers<void>();
		const chord = chordApply(Promise.resolve(), ["b"]);
		const applied = applying(chord, workers.promise).apply(context);
		await eventually(
			() => chord.ran,
			(ran) => ran.includes("workers"),
		);
		// The workers step has taken its list; a session opened now starts with the new `b`, which throws there.
		failures.worker("s2", {
			kind: "ready",
			report: { failed: [{ plugin: "b", error: new Error("b: setup threw") }] },
		});
		workers.resolve();
		await applied;
		assert.deepEqual(failures.followed.value, [
			{ host: { kind: "session", session: "s2" }, failed: [{ plugin: "b", lines: ["b: setup threw"] }] },
		]);
	});

	it("takes base reloads from the base steps alone: a worker of a session named server reports to its own entry", async () => {
		failures.serverStarted({ failed: [{ plugin: "a", error: new Error("a: broken") }] });
		const path = new Applying(
			{
				plugins: chordApply(Promise.resolve(), [], ["a"]),
				bases: INSTALLED_BASES,
				steps: () => ({
					server: step("server", "server", report([])),
					// The runner's step names its hosts by session id: `server` here is a session.
					workers: step("workers", "server", report(["a"])),
					web: step("web", "web", report([])),
				}),
				records,
				failures,
			},
			own.context,
		);
		await path.apply(context);
		assert.deepEqual(failures.followed.value, [
			{ host: { kind: "server" }, failed: [{ plugin: "a", lines: ["a: broken"] }] },
		]);
	});

	it("takes the page's step's report into the page's entry", async () => {
		failures.webStarted([{ plugin: "c", lines: ["c.tsx:1:2: broken"] }]);
		const path = new Applying(
			{
				plugins: chordApply(Promise.resolve()),
				bases: INSTALLED_BASES,
				steps: () => ({
					server: step("server", "server", report([])),
					workers: step("workers", "s1", report([])),
					web: step("web", "web", report(["c"])),
				}),
				records,
				failures,
			},
			own.context,
		);
		await path.apply(context);
		assert.deepEqual(failures.followed.value, [{ host: { kind: "web" }, failed: [] }]);
	});

	it("builds and records nothing for a requester gone before the rollout's first step", async () => {
		const turn = Promise.withResolvers<void>();
		const chord = chordApply(turn.promise);
		const requester = withCancel(context);
		const applied = applying(chord).apply(requester.context);
		requester.cancel(new Error("the requester left"));
		turn.resolve();
		await assert.rejects(applied, /the requester left/);
		await new Promise((resolve) => setImmediate(resolve));
		assert.deepEqual(chord.ran, []);
		assert.equal(records.followed.value, null);
	});

	it("ends only the wait of a requester gone during the rollout: the rollout runs on and is recorded", async () => {
		const workers = Promise.withResolvers<void>();
		const chord = chordApply(Promise.resolve());
		const requester = withCancel(context);
		const applied = applying(chord, workers.promise).apply(requester.context);
		// The server's step ran; the workers' waits for a slow worker.
		await eventually(
			() => chord.ran,
			(ran) => ran.includes("workers"),
		);
		requester.cancel(new Error("the control object restarted"));
		await assert.rejects(applied, /the control object restarted/);
		workers.resolve();
		const recorded = await eventually(
			() => records.followed.value,
			(last) => last !== null,
		);
		assert.deepEqual(chord.ran, ["server", "workers", "web"]);
		assert.equal(recorded?.steps.length, 3);
	});

	it("ends at the server's close, recording nothing", async () => {
		const turn = Promise.withResolvers<void>();
		const chord = chordApply(turn.promise);
		const applied = applying(chord).apply(context);
		own.cancel(new Error("the server closed"));
		turn.resolve();
		await assert.rejects(applied, /the server closed/);
		assert.equal(records.followed.value, null);
	});
});
