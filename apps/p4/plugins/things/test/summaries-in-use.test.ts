// Each kind's summary in use (`summaries-in-use.ts`, target §14): judged at every registration against the form
// recorded for the kind (its version and its schema's fingerprint), across reloads and restarts: the same shape built
// anew follows, a changed shape at the same version and a lower version are refused and reported (the one before
// stays, none after a restart or a reload of the store), a higher version is recorded and migrates the rows; a kind
// gone or declaring no summary has none in use, its declaration let go; a write waits for its kind's judgment.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineSummary,
	defineThing,
	defineWorkspace,
	type Facet,
	int,
	isChordError,
	obj,
	type P4Principal,
	type Schema,
	str,
} from "@earendil-works/p4/v1";
import { setRowFacts, Things, thingServer, workspaceServer } from "@earendil-works/p4/v1/server";
import { collected, eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { RowFacts } from "../row-facts.ts";
import { SummariesInUse } from "../summaries-in-use.ts";
import type { SummaryDeclaration } from "../summary.ts";
import type { WorkspaceKind } from "../workspace.ts";
import { THINGS, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
const PLUGIN = "p4-test-summary-forms";
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A session's shape whose summary is declared anew by each call, as a re-imported module declares it. */
const chat = (schema: Schema = obj({ turns: int() }), version = 1, migrate?: (old: unknown) => never) =>
	defineWorkspace("test.form-chat", {
		leaf: true,
		makers: "anyone",
		input: obj({}),
		summary: defineSummary({ version, schema, fields: [], migrate }),
	});

/** A thing kind whose summary is declared anew by each call. */
const note = (schema: Schema = obj({ title: str() })) =>
	defineThing("test.form-note", {
		version: 1,
		makers: "anyone",
		ticks: { read: { label: label("read") } },
		summary: defineSummary({ version: 1, schema, fields: [] }),
	});

/** The plugin serving `workspace` and `thing`. */
const facet = (workspace = chat(), thing = note()): Facet<P4Principal> =>
	defineFacet((host) => {
		thingServer(host, thing, { implement: () => ({}) });
		workspaceServer(host, workspace, {});
	});

/** A world with the plugin (`at`: a restart on that file), its store and the things object. */
async function opened(at?: string, plugin = facet()) {
	const w = await world(context, [{ name: PLUGIN, facet: plugin }], { at });
	const store = await w.host.get(ThingsStore, {}, context);
	const things = await w.host.get(Things, {}, context);
	const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	return { w, store, things, pi };
}

/** The reports so far that name a refused summary. */
function refusals(reported: ReturnType<typeof mockErrors>): string[] {
	return reported.mock.calls.map((call) => String(call.arguments[0])).filter((text) => text.includes("is refused"));
}

const mockErrors = (t: TestContext) => t.mock.method(console, "error", () => {});

/** Rejects with `invalid`. */
const refused = (call: Promise<unknown>) => assert.rejects(call, (error) => isChordError(error, "invalid"));

/** Waits until a refusal naming `kind` was reported. */
const refusalOf = (reported: ReturnType<typeof mockErrors>, kind: string) =>
	eventually(
		() => Promise.resolve(refusals(reported).filter((text) => text.includes(kind))),
		(found) => found.length > 0,
	);

describe("a kind's summary in use", () => {
	it("follows a reload that declares the same shape anew; refuses a changed shape at the same version", async (t) => {
		const { w, store, things, pi } = await opened();
		t.after(() => w.close(context));
		const Chat = chat();
		const row = await store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		const reported = mockErrors(t);
		await w.reload(PLUGIN, context, facet(chat(), note()));
		await setRowFacts(things, Chat, { row, summary: { turns: 5 } }, context);
		assert.deepEqual(refusals(reported), []);
		await w.reload(PLUGIN, context, facet(chat(obj({ words: int() }))));
		await refusalOf(reported, "test.form-chat");
		assert.ok(refusals(reported)[0]!.includes("the one before stays"));
		await setRowFacts(things, Chat, { row, summary: { turns: 6 } }, context);
		await refused(setRowFacts(things, Chat, { row, summary: { words: 6 } as never }, context));
		// A higher version follows, once the store has its registration.
		await w.reload(PLUGIN, context, facet(chat(obj({ words: int() }), 2, () => ({ words: 0 }) as never)));
		await eventually(
			() =>
				setRowFacts(things, Chat, { row, summary: { words: 7 } as never }, context).then(
					() => true,
					() => false,
				),
			(set) => set,
		);
	});

	it("keeps a refusal when the store reloads and the refused kind stays installed: it has none", async (t) => {
		const { w, store, things, pi } = await opened();
		t.after(() => w.close(context));
		const Chat = chat();
		const row = await store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		await setRowFacts(things, Chat, { row, summary: { turns: 1 } }, context);
		const reported = mockErrors(t);
		await w.reload(PLUGIN, context, facet(chat(obj({ words: int() }))));
		await refusalOf(reported, "test.form-chat");
		await w.reload(THINGS.name, context);
		await eventually(
			() => Promise.resolve(refusals(reported).filter((text) => text.includes("it has none"))),
			(found) => found.length > 0,
		);
		await refused(setRowFacts(things, Chat, { row, summary: { words: 7 } as never }, context));
		assert.deepEqual(
			w
				.rows("workspaces")
				.filter((r) => r.workspace === row)
				.map((r) => [String(r.summary), Number(r.summaryVersion)]),
			[['{"turns":1}', 1]],
		);
	});

	it("across a restart: a changed shape at the same version is refused, a lower version too, a higher one migrates", async (t) => {
		const first = await opened();
		const Chat = chat();
		const row = await first.store.makeWorkspace(
			{ kind: Chat.name, workspace: first.pi, name: "c", input: {}, by: BY },
			context,
		);
		await setRowFacts(first.things, Chat, { row, summary: { turns: 3 } }, context);
		const thing = await first.store.make(
			{ kind: note().name, workspace: first.pi, name: "n", input: {}, by: BY },
			context,
		);
		await setRowFacts(first.things, note(), { row: thing, summary: { title: "t" } }, context);
		await first.w.stop(context);
		const reported = mockErrors(t);

		const second = await opened(first.w.path, facet(chat(obj({ words: int() })), note(obj({ name: str() }))));
		await refusalOf(reported, "test.form-chat");
		await refusalOf(reported, "test.form-note");
		await refused(setRowFacts(second.things, Chat, { row, summary: { words: 1 } as never }, context));
		await refused(setRowFacts(second.things, note(), { row: thing, summary: { name: "n" } as never }, context));
		await second.w.stop(context);

		const turnsToWords = (old: unknown) => ({ words: (old as { turns: number }).turns * 10 }) as never;
		const third = await opened(first.w.path, facet(chat(obj({ words: int() }), 2, turnsToWords)));
		await eventually(
			() => Promise.resolve(third.w.rows("workspaces").find((r) => r.workspace === row)!),
			(r) => Number(r.summaryVersion) === 2,
		);
		assert.equal(String(third.w.rows("workspaces").find((r) => r.workspace === row)!.summary), '{"words":30}');
		await third.w.stop(context);

		const fourth = await opened(first.w.path, facet(chat()));
		t.after(async () => {
			await fourth.w.close(context);
			await first.w.close(context);
		});
		await eventually(
			() => Promise.resolve(refusals(reported).filter((text) => text.includes("version goes down"))),
			(found) => found.length > 0,
		);
		await refused(setRowFacts(fourth.things, Chat, { row, summary: { turns: 1 } }, context));
	});
});

describe("a kind gone or declaring no summary", () => {
	it("has none in use: a refused shape after it can't bring back the one before", async (t) => {
		const { w, store, things, pi } = await opened();
		t.after(() => w.close(context));
		const Chat = chat();
		const row = await store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		await setRowFacts(things, Chat, { row, summary: { turns: 1 } }, context);
		const none = defineWorkspace(Chat.name, { leaf: true, makers: "anyone", input: obj({}) });
		await w.reload(PLUGIN, context, facet(none));
		await eventually(
			() =>
				setRowFacts(things, Chat, { row, summary: { turns: 2 } }, context).then(
					() => false,
					() => true,
				),
			(refusedNow) => refusedNow,
		);
		const reported = mockErrors(t);
		await w.reload(PLUGIN, context, facet(chat(obj({ words: int() }))));
		await refusalOf(reported, Chat.name);
		assert.ok(refusals(reported)[0]!.includes("it has none"));
		await refused(setRowFacts(things, Chat, { row, summary: { turns: 3 } }, context));
		assert.notEqual(w.rows("workspaces").find((r) => r.workspace === row)!.summary, '{"turns":3}');
	});

	it("lets its declaration and its migrate go; its recorded form stays", async (t) => {
		const { w } = await opened();
		t.after(() => w.close(context));
		const migrates: WeakRef<object>[] = [];
		for (let i = 0; i < 8; i++) {
			const migrate = () => ({ total: i }) as never;
			migrates.push(new WeakRef(migrate));
			const Kind = defineWorkspace(`test.form-churn-${i}`, {
				leaf: true,
				makers: "anyone",
				input: obj({}),
				summary: defineSummary({ version: 2, schema: obj({ total: int() }), fields: [], migrate }),
			});
			await w.reload(PLUGIN, context, facet(Kind));
			await eventually(
				() => Promise.resolve(w.rows("summary-forms").some((r) => r.kind === Kind.name)),
				(recorded) => recorded,
			);
		}
		// Every kind but the last is gone: their declarations judged away with the next registration.
		assert.ok(await collected(migrates.slice(0, -1)), "a gone kind's migrate is still held");
		assert.equal(w.rows("summary-forms").filter((r) => String(r.kind).startsWith("test.form-churn-")).length, 8);
	});
});

describe("a summary write", () => {
	it("waits for its kind's declaration to be judged when the store's registry handler hasn't yet", async (t) => {
		const { w, store, things, pi } = await opened();
		t.after(() => w.close(context));
		const Chat = chat();
		const row = await store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		await setRowFacts(things, Chat, { row, summary: { turns: 1 } }, context);
		// The registry handler's notification of the next version is held back until the write is done.
		const seen = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const notify = SummariesInUse.prototype.notify;
		const held = t.mock.method(
			SummariesInUse.prototype,
			"notify",
			function (this: SummariesInUse, declared: Iterable<readonly [string, SummaryDeclaration]>, ctx: Context) {
				const pairs = [...declared];
				if (!pairs.some(([kind, summary]) => kind === Chat.name && summary.version === 2)) {
					notify.call(this, pairs, ctx);
					return;
				}
				seen.resolve();
				void release.promise.then(() => notify.call(this, pairs, ctx));
			},
		);
		try {
			await w.reload(PLUGIN, context, facet(chat(obj({ words: int() }), 2, () => ({ words: 0 }) as never)));
			await seen.promise;
			await setRowFacts(things, Chat, { row, summary: { words: 7 } as never }, context);
			const stored = w.rows("workspaces").find((r) => r.workspace === row)!;
			assert.deepEqual([stored.summary, Number(stored.summaryVersion)], ['{"words":7}', 2]);
		} finally {
			release.resolve();
			held.mock.restore();
		}
	});
});

/**
 * A `SummariesInUse` over recorded forms in memory: its transactions read and write `forms`; a read of the form of a
 * kind in `paused` waits until released.
 */
function judging() {
	const forms = new Map<string, { readonly kind: string; readonly version: number; readonly fingerprint: string }>();
	const reads: string[] = [];
	const paused = new Map<string, PromiseWithResolvers<void>>();
	const reached = new Map<string, PromiseWithResolvers<void>>();
	/** The kinds whose transactions fail (a storage error), and how many passes told the store. */
	const failing = new Set<string>();
	let judged = 0;
	const tx = {
		get: async (_table: unknown, { kind }: { readonly kind: string }) => {
			reads.push(kind);
			reached.get(kind)?.resolve();
			await paused.get(kind)?.promise;
			if (failing.has(kind)) throw new Error(`${kind}: the store failed`);
			return forms.get(kind);
		},
		put: (_table: unknown, row: { readonly kind: string; readonly version: number; readonly fingerprint: string }) =>
			void forms.set(row.kind, row),
	};
	const summaries = new SummariesInUse(
		{ summaryForms: {} } as never,
		(fn) => fn(tx as never),
		() => judged++,
	);
	return {
		summaries,
		forms,
		reads,
		failing,
		judged: () => judged,
		/** Pauses the form reads of kind `kind`: answers when one is reached, and the release. */
		pause(kind: string) {
			paused.set(kind, Promise.withResolvers());
			reached.set(kind, Promise.withResolvers());
			return { reached: reached.get(kind)!.promise, release: () => paused.get(kind)!.resolve() };
		},
	};
}

const turns = () => defineSummary({ version: 1, schema: obj({ turns: int() }), fields: [] });
const words = () => defineSummary({ version: 1, schema: obj({ words: int() }), fields: [] });
const blocker = defineSummary({ version: 1, schema: obj({ block: int() }), fields: [] });

describe("registry changes behind a running judgment", () => {
	for (const transition of ["gone", "declaring no summary"]) {
		it(`a kind ${transition}, then back with a changed shape at its version, is no direct replacement`, async (t) => {
			const reported = mockErrors(t);
			const { summaries, pause } = judging();
			const accepted = turns();
			summaries.notify([["chat", accepted]], context);
			await summaries.settled();
			assert.equal(summaries.of("chat"), accepted);
			// Another kind's judgment runs (its form read paused) while the kind goes and comes back.
			const held = pause("blocker");
			summaries.notify(
				[
					["chat", accepted],
					["blocker", blocker],
				],
				context,
			);
			await held.reached;
			// Gone and declaring none read alike here: the registries leave it out.
			summaries.notify([["blocker", blocker]], context);
			summaries.notify(
				[
					["chat", words()],
					["blocker", blocker],
				],
				context,
			);
			held.release();
			await summaries.settled();
			assert.equal(summaries.of("chat"), undefined);
			assert.ok(refusals(reported).some((text) => text.includes("chat") && text.includes("it has none")));
		});
	}

	it("keep nothing per notification: one judgment runs again for the latest declarations, the ones between let go", async () => {
		const { summaries, reads, pause } = judging();
		const held = pause("blocker");
		summaries.notify(
			[
				["blocker", blocker],
				["queue-0", turns()],
			],
			context,
		);
		await held.reached;
		const between: WeakRef<object>[] = [];
		// Each notification's declarations built where nothing of the test keeps them.
		const notifyNext = (k: number) => {
			const summary = turns();
			if (k < 32) between.push(new WeakRef(summary));
			summaries.notify(
				[
					["blocker", blocker],
					[`queue-${k}`, summary],
				],
				context,
			);
		};
		for (let k = 1; k <= 32; k++) notifyNext(k);
		assert.ok(await collected(between), "a notification behind the running judgment keeps its declarations");
		held.release();
		await summaries.settled();
		// Kinds are judged one at a time: the first queue kind went before its turn, so only the latest's form is read.
		assert.deepEqual(
			reads.filter((kind) => kind.startsWith("queue-")),
			["queue-32"],
		);
		assert.ok(summaries.of("queue-32") !== undefined && summaries.of("queue-0") === undefined);
	});
});

/** The plugin serving the thing kind and `workspaces`. */
const serving = (...workspaces: WorkspaceKind[]): Facet<P4Principal> =>
	defineFacet((host) => {
		thingServer(host, note(), { implement: () => ({}) });
		for (const kind of workspaces) workspaceServer(host, kind, {});
	});

describe("the judging loop", () => {
	it("judges a notification that lands right as a pass ends, a microtask after the last", async () => {
		const { summaries } = judging();
		const first = turns();
		summaries.notify([["chat", first]], context);
		await summaries.settled();
		// A notification of nothing new, then one of a next version a microtask later: the loop's last look sees it.
		summaries.notify([["chat", first]], context);
		const next = defineSummary({
			version: 2,
			schema: obj({ words: int() }),
			fields: [],
			migrate: () => ({ words: 9 }),
		});
		await new Promise<void>((resolve) =>
			queueMicrotask(() => {
				summaries.notify([["chat", next]], context);
				resolve();
			}),
		);
		await summaries.settled();
		assert.equal(summaries.of("chat"), next);
	});

	it("a failed kind's judgment holds no other back, and is tried again after the backoff with no other event", async (t) => {
		const reported = mockErrors(t);
		const { summaries, failing, judged } = judging();
		failing.add("broken");
		const chatNext = turns();
		summaries.notify(
			[
				["broken", turns()],
				["chat", chatNext],
			],
			context,
		);
		await eventually(
			() => Promise.resolve(summaries.of("chat")),
			(inUse) => inUse === chatNext,
		);
		assert.equal(summaries.of("broken"), undefined);
		assert.ok(
			reported.mock.calls.some((call) => String(call.arguments[0]).includes("judging broken's summary failed")),
		);
		const told = judged();
		failing.delete("broken");
		// The backoff's first delay is a second: the retry comes without another notification.
		await eventually(
			() => Promise.resolve(summaries.of("broken")),
			(inUse) => inUse !== undefined,
		);
		assert.ok(judged() > told, "the pass that put it in use told the store");
	});

	it("a write for a kind whose judgment failed is refused unavailable, never checked against the summary before", async (t) => {
		mockErrors(t);
		const { summaries, failing } = judging();
		const before = turns();
		summaries.notify([["chat", before]], context);
		await summaries.settled();
		failing.add("chat");
		const next = words();
		summaries.notify([["chat", next]], context);
		await assert.rejects(summaries.ready("chat", next, context), (error) => isChordError(error, "unavailable"));
		// The one in use stays the earlier one, but no write is checked against it under the new declaration.
		assert.equal(summaries.of("chat"), before);
		failing.delete("chat");
		await eventually(
			() =>
				summaries.ready("chat", next, context).then(
					() => true,
					() => false,
				),
			(ready) => ready,
		);
	});

	it("forgets a kind gone that was never judged at once, and one judged away at the next judgment", async () => {
		const { summaries, pause } = judging();
		const held = pause("blocker");
		summaries.notify([["blocker", blocker]], context);
		await held.reached;
		for (let k = 0; k < 16; k++) {
			summaries.notify(
				[
					["blocker", blocker],
					[`queue-${k}`, turns()],
				],
				context,
			);
		}
		// The blocker, in its transaction, and the latest queue kind; none of the fifteen between.
		assert.equal(summaries.kinds, 2);
		held.release();
		await summaries.settled();
		summaries.notify([["blocker", blocker]], context);
		await summaries.settled();
		assert.equal(summaries.kinds, 1);
	});
});

describe("a running migration", () => {
	it("holds no gone kind's declaration across its batches: it reads each kind's summary by name", async (t) => {
		const { w, store, things, pi } = await opened();
		t.after(() => w.close(context));
		const Chat = chat();
		const row = await store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		await setRowFacts(things, Chat, { row, summary: { turns: 1 } }, context);
		// Its writes pause after the first batch that moved rows.
		const moved = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		t.after(() => release.resolve());
		const migrate = RowFacts.prototype.migrate;
		t.mock.method(RowFacts.prototype, "migrate", function (this: RowFacts, write: never, ctx: Context) {
			const paused = async (fn: never, c: Context) => {
				const n = await (write as (fn: never, c: Context) => Promise<number>)(fn, c);
				if (n > 0) {
					moved.resolve();
					await release.promise;
				}
				return n;
			};
			return migrate.call(this, paused as never, ctx);
		});
		const others: WeakRef<object>[] = [];
		// Built where nothing of the test keeps them: only the plugin they are served by.
		const cohort = () =>
			Array.from({ length: 8 }, (_, i) => {
				const migrateOther = () => ({ k: i }) as never;
				others.push(new WeakRef(migrateOther));
				return defineWorkspace(`test.form-cohort-${i}`, {
					leaf: true,
					makers: "anyone",
					input: obj({}),
					summary: defineSummary({ version: 2, schema: obj({ k: int() }), fields: [], migrate: migrateOther }),
				});
			});
		const ChatV2 = chat(obj({ words: int() }), 2, () => ({ words: 1 }) as never);
		await w.reload(PLUGIN, context, serving(...cohort(), ChatV2));
		await moved.promise;
		await w.reload(PLUGIN, context, serving(ChatV2));
		assert.ok(await collected(others), "the migration holds the declarations it started with");
		release.resolve();
	});
});
