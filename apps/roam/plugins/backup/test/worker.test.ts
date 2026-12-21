// The backup plugin on a session's worker (plugin tier): the store's outbox is turned on once the session is backed up,
// and stays on when backup is turned off (the session is only paused); the uploads follow the server: paused
// `no_target` while none is chosen, uploading once one is (the worker kept busy meanwhile, and while a report is on its
// way to the server), a bookmark per target, paused `off` when backup is turned off; a paused session's pending commits
// are dropped past 30 days; an input (what a person sent) or an answer is urgent, also from a harness open before the
// facet started. A stand-in server serves `SessionBackup` with what the test sets.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import {
	allow,
	arr,
	bool,
	constant,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	int,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	Server,
	union,
} from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import { ids, testPlugin } from "@earendil-works/pi-roam/v1/testing";
import { WorkerBusy, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { eventually } from "../../../test/until.ts";
import { BackupStatus, BackupTargetId } from "../contract.ts";
import { type DeviceId, SessionBackup } from "../own.ts";
import { MAX_PAUSE_MS } from "../pause.ts";
import { followUrgent, isUrgentCommit } from "../worker.ts";

const backupTestPlugin = plugin("backup-test");

/** Two targets' ids: the backup's own brand, made here for the test. */
const T1 = "t1" as BackupTargetId;
const T2 = "t2" as BackupTargetId;

/** The plugin's directory. */
const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** The test's switch on the stand-in server: what `SessionBackup` shows, and what the worker reported. */
const Switch = backupTestPlugin.remote("switch", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	methods: {
		set: method(bool()),
		setTarget: method(union([BackupTargetId, nul()])),
		reports: method(obj({}), arr(BackupStatus)),
	},
});

/** Where the stand-in keeps what the switch sets and what the worker reported. */
const Value = backupTestPlugin.local("value", {
	version: 1,
	params: {},
	members: {
		enabled: bool(),
		target: union([BackupTargetId, nul()]),
		set: method(bool()),
		setTarget: method(union([BackupTargetId, nul()])),
		report: method(BackupStatus),
		reports: method(obj({}), arr(BackupStatus)),
	},
});

/** While set, the stand-in's `begin` waits for it: an upload held in flight. */
let held: Promise<void> | undefined;

/** While set, the stand-in's `report` of a `synced` state waits for it: a report held on its way. */
let heldSynced: Promise<void> | undefined;

/** How many `synced` reports reached the stand-in, held or not. */
let syncedArrived = 0;

/**
 * A stand-in server: `SessionBackup` for any worker, its `enabled` and `target` set through `Switch`, its reports kept.
 * It takes every slot without its body (a target that has it already): the relay is `uploads.ts`'s, tested there.
 */
const standIn = defineFacet((host) => {
	host.serve(Value, (_params, self) => {
		const enabled = self.writable<boolean>(false);
		const target = self.writable<BackupTargetId | null>(null);
		const reports: BackupStatus[] = [];
		return {
			enabled: self.derive([enabled], ([value]) => value),
			target: self.derive([target], ([value]) => value),
			set: async (on: boolean) => {
				enabled.set(on);
				return null;
			},
			setTarget: async (chosen: BackupTargetId | null) => {
				target.set(chosen);
				return null;
			},
			report: async (status: BackupStatus) => {
				reports.push(status);
				return null;
			},
			reports: async () => [...reports],
		};
	});
	host.serve(Switch, (_params, _principal, self) => {
		const value = self.get(Value, {});
		return {
			set: (on, ctx) => value.set(on, ctx),
			setTarget: (chosen, ctx) => value.setTarget(chosen, ctx),
			reports: (args, ctx) => value.reports(args, ctx),
		};
	});
	host.serve(
		SessionBackup,
		(_params, _principal, _admitted, self) => {
			const value = self.get(Value, {});
			return {
				enabled: value.enabled,
				device: constant("dev-test" as DeviceId),
				target: value.target,
				report: async ({ status }, ctx) => {
					if (status.state.kind === "synced") {
						syncedArrived++;
						await heldSynced;
					}
					return value.report(status, ctx);
				},
				begin: async () => {
					await held;
					return { kind: "result", result: { type: "created" } };
				},
				append: async () => null,
				finish: async () => ({ type: "created" }),
				abort: async () => null,
				describe: async () => null,
			};
		},
		// Every worker: the stand-in admits as the real door does for workers.
		{ admit: () => constant(allow({ session: ids.session("s1") })) },
	);
});

/** A table on the worker the test writes: one row per commit of the session's store. */
const Rows = backupTestPlugin.table("rows", { version: 1, columns: { n: int() }, key: ["n"] });

/** The object owning `Rows` on the worker: `add` commits one row. */
const Writer = backupTestPlugin.local("writer", { version: 1, params: {}, members: { add: method(int()) } });

/**
 * The worker's stubs: `Writer`, and the harness plugin's `SessionHarness` with no harness open (as before it opens).
 */
const writer = defineFacet((host) => {
	host.serve(SessionHarness, { compose: (table) => table[0]?.value });
	host.serve(Writer, (_params, self) => {
		const rows = self.table(Rows);
		return {
			add: async (n, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { n });
					return null;
				}, ctx),
		};
	});
});

/** The plugin's worker facet on session `s1`, linked to the stand-in server. */
async function withWorkerFacet(
	test: (t: Awaited<ReturnType<typeof testPlugin>>) => Promise<void>,
	more: readonly PluginFacet<PiRoamPrincipal>[] = [],
): Promise<void> {
	const t = await testPlugin(
		PLUGIN,
		{
			kind: "worker",
			session: ids.session("s1"),
			server: [{ name: "backup-test", facet: standIn }],
			stubs: [{ name: "backup-test-writer", facet: writer }, ...more],
		},
		context,
	);
	try {
		await test(t);
	} finally {
		await t.close(context);
	}
}

/** Sets what the stand-in's `SessionBackup.enabled` shows. */
async function setEnabled(t: Awaited<ReturnType<typeof testPlugin>>, on: boolean): Promise<void> {
	await t.root(async (ctx) => (await ctx.get(Switch, {})).set(on, ctx), context);
}

/** Whether the session store records an outbox now. */
async function outboxOn(t: Awaited<ReturnType<typeof testPlugin>>): Promise<boolean> {
	return (await t.host.registry(WorkerRuntime, context)).value.store.outbox !== undefined;
}

/** Every `on` the worker passes to its store's `setOutbox`, in order, from now on. */
async function recordSetOutbox(t: Awaited<ReturnType<typeof testPlugin>>): Promise<boolean[]> {
	const store = (await t.host.registry(WorkerRuntime, context)).value.store;
	const setOutbox = store.setOutbox.bind(store);
	const calls: boolean[] = [];
	store.setOutbox = (on, ctx) => {
		calls.push(on);
		return setOutbox(on, ctx);
	};
	return calls;
}

/** What `SessionBackup.enabled` shows on the worker now. */
async function enabledOnWorker(t: Awaited<ReturnType<typeof testPlugin>>): Promise<boolean> {
	return t.root(async (ctx) => (await ctx.get(SessionBackup, {})).enabled.value, context);
}

describe("the session store's outbox", () => {
	it("is off until the session is backed up, then on", async () => {
		await withWorkerFacet(async (t) => {
			assert.equal(await outboxOn(t), false);
			await setEnabled(t, true);
			assert.equal(
				await eventually(
					() => outboxOn(t),
					(on) => on,
				),
				true,
			);
		});
	});

	it("is never turned off when backup is turned off: the session is only paused", async () => {
		await withWorkerFacet(async (t) => {
			const calls = await recordSetOutbox(t);
			await setEnabled(t, true);
			await eventually(
				() => calls.length,
				(count) => count === 1,
			);
			await setEnabled(t, false);
			// The worker saw `false` once its own reference shows it: the facet's reference is on the same link.
			await eventually(
				() => enabledOnWorker(t),
				(on) => !on,
			);
			await setEnabled(t, true);
			await eventually(
				() => calls.length,
				(count) => count >= 2,
			);
			assert.deepEqual(calls, [true, true]);
		});
	});
});

/** What the worker reported so far. */
function reports(t: Awaited<ReturnType<typeof testPlugin>>): Promise<BackupStatus[]> {
	return t.root(async (ctx) => (await ctx.get(Switch, {})).reports({}, ctx), context);
}

/** Commits row `n` to the session's store. */
async function commit(t: Awaited<ReturnType<typeof testPlugin>>, n: number): Promise<void> {
	await t.root(async (ctx) => (await ctx.get(Writer, {})).add(n, ctx), context);
}

describe("the session's uploads", () => {
	it("wait while no target is chosen, start once one is, and keep a bookmark per target", async () => {
		await withWorkerFacet(async (t) => {
			const { dir } = (await t.host.registry(WorkerRuntime, context)).value;
			await setEnabled(t, true);
			await eventually(
				() => reports(t),
				(all) => all.some(({ state }) => state.kind === "paused" && state.reason === "no_target"),
			);
			await commit(t, 1);
			await t.root(async (ctx) => (await ctx.get(Switch, {})).setTarget(T1, ctx), context);
			await eventually(
				() => existsSync(join(dir, "backup", "t1", "s1.json")),
				(written) => written,
			);
			// Another target: its own bookmark, the first one kept for a switch back.
			await commit(t, 2);
			await t.root(async (ctx) => (await ctx.get(Switch, {})).setTarget(T2, ctx), context);
			await eventually(
				() => existsSync(join(dir, "backup", "t2", "s1.json")),
				(written) => written,
			);
			assert.ok(existsSync(join(dir, "backup", "t1", "s1.json")));
			assert.ok((await reports(t)).some(({ state }) => state.kind === "synced"));
		});
	});

	// Waits out the ordinary flush (5 s, Chord's `FlushScheduler`) for its second commit: a slow case, every gate runs it
	// in a lane of its own.
	it("upload a commit made while running, within the ordinary flush (slow)", async () => {
		await withWorkerFacet(async (t) => {
			const { dir, store } = (await t.host.registry(WorkerRuntime, context)).value;
			await t.root(async (ctx) => (await ctx.get(Switch, {})).setTarget(T1, ctx), context);
			await setEnabled(t, true);
			await commit(t, 1);
			const bookmark = join(dir, "backup", "t1", "s1.json");
			const head = () =>
				readFile(bookmark, "utf8").then(
					(text) => JSON.parse(text).syncedHead as number,
					() => 0,
				);
			await eventually(head, (synced) => synced === store.lastSeq);
			// Committed after the uploader's first upload: only the store's commit announcement sends it.
			await commit(t, 2);
			await eventually(head, (synced) => synced === store.lastSeq);
		});
	});

	it("keep the worker busy while an upload is in flight", async () => {
		await withWorkerFacet(async (t) => {
			const busy = await t.host.registry(WorkerBusy, context);
			const gate = Promise.withResolvers<void>();
			held = gate.promise;
			try {
				await t.root(async (ctx) => (await ctx.get(Switch, {})).setTarget(T1, ctx), context);
				await setEnabled(t, true);
				await commit(t, 1);
				await eventually(
					() => busy.value,
					(n) => n === 1,
				);
			} finally {
				held = undefined;
				gate.resolve();
			}
			await eventually(
				() => busy.value,
				(n) => n === 0,
			);
		});
	});

	it("keep the worker busy while the upload's last report is on its way to the server", async () => {
		await withWorkerFacet(async (t) => {
			const busy = await t.host.registry(WorkerBusy, context);
			const gate = Promise.withResolvers<void>();
			heldSynced = gate.promise;
			try {
				const arrived = syncedArrived;
				await t.root(async (ctx) => (await ctx.get(Switch, {})).setTarget(T1, ctx), context);
				await setEnabled(t, true);
				await commit(t, 1);
				// The upload ended (its `uploading` over); its `synced` report waits at the server: still busy.
				await eventually(
					() => syncedArrived,
					(n) => n > arrived,
				);
				assert.equal(busy.value, 1);
			} finally {
				heldSynced = undefined;
				gate.resolve();
			}
			await eventually(
				() => busy.value,
				(n) => n === 0,
			);
			assert.ok((await reports(t)).some(({ state }) => state.kind === "synced"));
		});
	});

	it("pause when backup is turned off", async () => {
		await withWorkerFacet(async (t) => {
			await t.root(async (ctx) => (await ctx.get(Switch, {})).setTarget(T1, ctx), context);
			await setEnabled(t, true);
			await commit(t, 1);
			await setEnabled(t, false);
			await eventually(
				() => reports(t),
				(all) => all.some(({ state }) => state.kind === "paused" && state.reason === "off"),
			);
		});
	});
});

describe("a paused session's outbox", () => {
	it("is dropped when backup is turned off long after it paused, and forgotten once uploads run", async () => {
		await withWorkerFacet(async (t) => {
			const { dir, store } = (await t.host.registry(WorkerRuntime, context)).value;
			const file = join(dir, "backup", "paused.json");
			await setEnabled(t, true);
			await eventually(
				() => existsSync(file),
				(written) => written,
			);
			await commit(t, 1);
			await commit(t, 2);
			// Paused 31 days ago: turning backup off checks, and drops both.
			await writeFile(file, JSON.stringify({ since: Date.now() - 31 * 24 * 60 * 60 * 1000 }));
			await setEnabled(t, false);
			await eventually(
				() => store.outbox?.floor,
				(floor) => floor === store.lastSeq,
			);
			await t.root(async (ctx) => (await ctx.get(Switch, {})).setTarget(T1, ctx), context);
			await setEnabled(t, true);
			await eventually(
				() => existsSync(file),
				(written) => !written,
			);
		});
	});

	it("is dropped by a commit once the pause passed 30 days", async () => {
		await withWorkerFacet(async (t) => {
			const { dir, store } = (await t.host.registry(WorkerRuntime, context)).value;
			mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
			try {
				await setEnabled(t, true);
				// Paused (no target) and recorded: from here only the commits' checks can drop.
				await eventually(
					() => existsSync(join(dir, "backup", "paused.json")),
					(written) => written,
				);
				await commit(t, 1);
				mock.timers.tick(MAX_PAUSE_MS);
				await commit(t, 2);
				await eventually(
					() => store.outbox?.floor,
					(floor) => floor === store.lastSeq,
				);
			} finally {
				mock.timers.reset();
			}
		});
	});
});

/** How often the stand-in open harness was observed. */
let observed = 0;

/**
 * A harness open before the backup's worker facet starts: a stand-in whose Durable only counts `observeCommits` (the
 * members `followUrgent` uses; a cast: the rest of `OpenHarness` is never read).
 */
const openHarness: PluginFacet<PiRoamPrincipal> = {
	name: "backup-test-open-harness",
	facet: defineFacet((host) =>
		contribute(host, "open-harness", (self) =>
			self.contribute(SessionHarness, {
				durable: {
					observeCommits: () => {
						observed++;
						return { detach: () => {} };
					},
				},
			} as unknown as OpenHarness),
		),
	),
};

describe("the harness's urgent commits", () => {
	it("are followed for a harness already open when backup starts", async () => {
		// Reviewers' reproduction (Astra, ERNDL-1269, 2026-12-03): the watch called back on changes only, so a harness
		// open before the facet started was never observed and urgent commits waited for the ordinary flush.
		const before = observed;
		await withWorkerFacet(
			async (t) => {
				await t.root(async (ctx) => (await ctx.get(Switch, {})).setTarget(T1, ctx), context);
				await setEnabled(t, true);
				await eventually(
					() => observed,
					(n) => n > before,
				);
			},
			[openHarness],
		);
	});
});

describe("an urgent commit", () => {
	it("is passed on to the uploader as urgent; another commit is not", () => {
		let advance: ((publication: unknown) => void) | undefined;
		// A stand-in harness: `followUrgent` calls `observeCommits` only.
		const durable = {
			observeCommits: (observer: { advance(publication: unknown): void }) => {
				advance = (publication) => observer.advance(publication);
				return { detach: () => {} };
			},
		} as unknown as Parameters<typeof followUrgent>[0];
		const calls: boolean[] = [];
		followUrgent(durable, () => ({ committed: (urgent: boolean) => void calls.push(urgent) }));
		advance?.({ seq: 1, changes: [{ type: "entry", value: { kind: "pi.tool-result" } }] });
		advance?.({ seq: 2, changes: [{ type: "entry", value: { kind: "pi.user" } }] });
		assert.deepEqual(calls, [true]);
	});

	it("is one with what a person sent, an answer, or a settled submission", () => {
		const entry = (kind: string) =>
			({ seq: 1, changes: [{ type: "entry", value: { kind } }] }) as unknown as Parameters<typeof isUrgentCommit>[0];
		assert.equal(isUrgentCommit(entry(INPUT_ENTRY)), true, "an input entry is urgent");
		assert.equal(isUrgentCommit(entry("pi.user")), true);
		assert.equal(isUrgentCommit(entry("pi.assistant")), true);
		assert.equal(isUrgentCommit(entry("pi.tool-result")), false);
		const submission = { seq: 1, changes: [{ type: "submission", value: { status: "done" } }] };
		assert.equal(isUrgentCommit(submission as unknown as Parameters<typeof isUrgentCommit>[0]), true);
	});
});
