// What the subagents worker (plugins/subagents/worker.ts) reads to report a subagent's run failure: `failureSource`
// decides, and the real worker facet, on a Durable double that counts reads, reads a subagent's live document only when
// it can have changed (first report, new entries, its work ended), so an idle subagent costs one entries read; an
// archived one costs nothing until it writes entries.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
	CommitObserver,
	CommitPublication,
	ConversationId,
	EntryId,
	EntryRecord,
	LiveState,
	Observer,
	TaskGraph,
} from "@earendil-works/pi-durable";
import { LiveDoc } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT } from "@p2/app/v1";
import { Subagents } from "../../plugins/subagents/contract.ts";
import { Subagents as Registry, type SubagentState } from "../../plugins/subagents/contract.worker.ts";
import { withStoredDetails } from "../../plugins/subagents/server.ts";
import subagentsWorker, { failureSource } from "../../plugins/subagents/worker.ts";
import type { Ctx } from "../../src/runtime/chord.ts";
import { Server } from "../../src/runtime/chord.ts";
import { Extensions, type HarnessParts } from "../../src/runtime/worker.ts";
import { poll, testHost, workerFacet } from "./helpers.ts";

const id = (value: number) => value as EntryId;

describe("failureSource", () => {
	const known = { lastEntryId: id(7), updatedAt: 1, failure: { reason: "aborted" } };

	it("keeps the cached failure of an idle subagent: same newest entry, no end", () => {
		assert.deepEqual(failureSource(known, id(7), false), { kind: "cached", failure: { reason: "aborted" } });
		assert.deepEqual(failureSource({ ...known, failure: undefined }, id(7), false), {
			kind: "cached",
			failure: undefined,
		});
	});

	it("reads after a new entry", () => {
		assert.deepEqual(failureSource(known, id(8), false), { kind: "read" });
	});

	it("reads after its work ended without a new entry", () => {
		assert.deepEqual(failureSource(known, id(7), true), { kind: "read" });
	});

	it("reads a subagent the reports do not know yet (first report, worker start)", () => {
		assert.deepEqual(failureSource(undefined, id(7), false), { kind: "read" });
		assert.deepEqual(failureSource(undefined, undefined, false), { kind: "read" });
	});

	it("keeps the cached failure of a subagent without entries", () => {
		assert.deepEqual(failureSource({ ...known, lastEntryId: undefined }, undefined, false), {
			kind: "cached",
			failure: { reason: "aborted" },
		});
	});
});

/**
 * `count` subagents (conversations 2, 3, …; the first `archived` of them archived) on a Durable double: every
 * conversation, entries and live document read is counted by conversation, with the page size each entries read asked
 * for.
 */
function durableDouble(count = 3, archived = 0) {
	const agent = (conversationId: number) => ({
		conversationId: conversationId as ConversationId,
		model: "faux/faux-1",
		thinkingLevel: "off",
		tools: ["read"],
		reported: [],
		...(conversationId < archived + 2 ? { archived: true as const } : {}),
	});
	const conversations = Array.from({ length: count }, (_, index) => index + 2);
	const registry: SubagentState = {
		agents: Object.fromEntries(conversations.map((conversation) => [`agent-${conversation}`, agent(conversation)])),
		reporters: {},
	};
	const entries = new Map<number, EntryRecord[]>(conversations.map((conversation) => [conversation, []]));
	const lives = new Map<number, LiveState>();
	const reads = {
		conversations: [] as number[],
		entries: [] as number[],
		live: [] as number[],
		limits: [] as number[],
	};
	let nextEntry = 1;
	let commits: CommitObserver | undefined;
	let graph: Observer<TaskGraph> | undefined;
	const append = (conversation: number, text: string): void => {
		entries.get(conversation)?.push({
			id: id(nextEntry++),
			conversationId: conversation as ConversationId,
			kind: "pi.user",
			model: [{ role: "user", content: text, timestamp: nextEntry }],
		});
	};
	const conversationOf = (conversation: number) => ({
		id: conversation,
		entries: async (query: { minEntryId?: number }, limit: number) => {
			reads.entries.push(conversation);
			reads.limits.push(limit);
			const all = entries.get(conversation) ?? [];
			return {
				items: all
					.filter((entry) => entry.id >= (query.minEntryId ?? 0))
					.toReversed()
					.slice(0, limit),
			};
		},
	});
	const durable = {
		snapshot: async (token: unknown, conversation: number) => {
			if (token === Registry) return registry;
			if (token === LiveDoc) {
				reads.live.push(conversation);
				return lives.get(conversation);
			}
			return undefined;
		},
		conversation: async (conversation: number) => {
			reads.conversations.push(conversation);
			return conversationOf(conversation);
		},
		observeCommits: (observer: CommitObserver) => {
			commits = observer;
			return { detach: () => {} };
		},
		observeTaskGraph: async (observer: Observer<TaskGraph>) => {
			graph = observer;
			return { value: { tasks: {} }, detach: () => {} };
		},
		commit: async () => {},
	};
	return {
		durable,
		reads,
		lives,
		append,
		/** A commit appending an entry to `conversation`, published as Durable publishes it. */
		write(conversation: number, text: string, ctx: Ctx): void {
			append(conversation, text);
			const change = { type: "entry", value: { conversationId: conversation } };
			commits?.advance({ seq: nextEntry, changes: [change] } as unknown as CommitPublication, ctx);
		},
		/** The task graph with foreground work on `busy`. */
		tasks(busy: readonly number[], ctx: Ctx): void {
			const tasks = Object.fromEntries(
				busy.map((conversation, index) => [index + 1, { conversationId: conversation, background: false }]),
			);
			graph?.advance({ kind: "value", value: { tasks } as unknown as TaskGraph, ops: [], retired: false }, ctx);
		},
		reset(): void {
			reads.conversations.length = 0;
			reads.entries.length = 0;
			reads.live.length = 0;
			reads.limits.length = 0;
		},
	};
}

describe("withStoredDetails (the server's children)", () => {
	const base = { name: "a", conversationId: 2, model: "faux/faux-1", thinkingLevel: "off", tools: [] };
	const stored = new Map([[2, { ...base, lastEntryId: 40, updatedAt: 5, failure: { reason: "aborted" } }]]);

	it("keeps the stored details of an archived child reported without them", () => {
		assert.deepEqual(withStoredDetails({ ...base, archived: true, lastEntryId: 0 }, stored), {
			...base,
			archived: true,
			lastEntryId: 40,
			updatedAt: 5,
			failure: { reason: "aborted" },
		});
	});

	it("takes what a report read, and an active child as reported", () => {
		const read = { ...base, archived: true, lastEntryId: 41, updatedAt: 6 };
		assert.equal(withStoredDetails(read, stored), read);
		const active = { ...base, lastEntryId: 0 };
		assert.equal(withStoredDetails(active, stored), active);
		const unknown = { ...base, conversationId: 3, archived: true, lastEntryId: 0 };
		assert.equal(withStoredDetails(unknown, stored), unknown);
	});
});

describe("the subagents worker's reads", () => {
	it("reads a live document only for a subagent with new entries or whose work ended", async (t) => {
		const double = durableDouble();
		const reports: { conversationId: number; failure?: { reason: string; detail?: string } }[][] = [];
		const fixture = await testHost({
			// At the server's address, so the stub of the server's `Subagents` takes the worker's reports in place.
			address: Server(),
			kind: "worker",
			facets: [workerFacet({ harness: { durable: double.durable } as unknown as HarnessParts }), subagentsWorker],
			stubs: [
				[
					Subagents,
					() => ({
						report: ({ children }: { children: (typeof reports)[number] }) => {
							reports.push(children);
							return null;
						},
					}),
					["worker"],
				],
			],
		});
		t.after(() => fixture.close());
		// The worker's extensions, as its Harness holds them: holding them starts the subagent tools and their reporter.
		await fixture.host.registry(Extensions, BACKGROUND_CONTEXT);
		const sorted = (values: readonly number[]) => values.toSorted((a, b) => a - b);
		const report = async (count: number, what: string) => {
			await poll(() => reports.length >= count, what);
			// Nothing else is pending: a later report would show in the counts below.
			await new Promise((resolve) => setTimeout(resolve, 100));
			assert.equal(reports.length, count, `${what}: exactly one report`);
			return reports.at(-1)!;
		};
		const failureOf = (children: (typeof reports)[number], conversation: number) =>
			children.find((child) => child.conversationId === conversation)?.failure;

		// First report: every subagent is new, so each one's live document is read once.
		await report(1, "the first report");
		assert.deepEqual(sorted(double.reads.entries), [2, 3, 4]);
		assert.deepEqual(sorted(double.reads.live), [2, 3, 4]);

		// One subagent writes an entry: one entries read each, one live read (its own).
		await fixture.root(async (ctx) => {
			double.reset();
			double.write(2, "hello", ctx);
		});
		await report(2, "the report after an entry of a");
		assert.deepEqual(sorted(double.reads.entries), [2, 3, 4]);
		assert.deepEqual(double.reads.live, [2]);

		// b's run is stopped without an entry: its work ending wakes a report that reads only its live document.
		await fixture.root(async (ctx) => double.tasks([3], ctx));
		await fixture.root(async (ctx) => {
			double.reset();
			double.lives.set(3, { runFailure: { taskId: 1 as never, inputs: [], reason: "aborted" } });
			double.tasks([], ctx);
		});
		const stopped = await report(3, "the report after b's work ended");
		assert.deepEqual(sorted(double.reads.entries), [2, 3, 4]);
		assert.deepEqual(double.reads.live, [3]);
		assert.deepEqual(failureOf(stopped, 3), { reason: "aborted" });

		// a writes again: b's failure comes from the cache, unchanged, with no read of its live document.
		await fixture.root(async (ctx) => {
			double.reset();
			double.write(2, "again", ctx);
		});
		const later = await report(4, "the report after a's second entry");
		assert.deepEqual(sorted(double.reads.entries), [2, 3, 4]);
		assert.deepEqual(double.reads.live, [2]);
		assert.deepEqual(failureOf(later, 3), { reason: "aborted" });
		assert.equal(failureOf(later, 4), undefined);
	});
});

describe("the subagents worker at scale", () => {
	it("reads one newest entry of each of 500 finished subagents for the first report, and never a page", async (t) => {
		const double = durableDouble(500);
		for (let conversation = 2; conversation < 502; conversation++) double.append(conversation, "done");
		const reports: unknown[] = [];
		const fixture = await testHost({
			address: Server(),
			kind: "worker",
			facets: [workerFacet({ harness: { durable: double.durable } as unknown as HarnessParts }), subagentsWorker],
			stubs: [
				[
					Subagents,
					() => ({
						report: ({ children }: { children: unknown[] }) => {
							reports.push(children);
							return null;
						},
					}),
					["worker"],
				],
			],
		});
		t.after(() => fixture.close());
		await fixture.host.registry(Extensions, BACKGROUND_CONTEXT);
		await poll(() => reports.length >= 1, "the first report");
		assert.equal((reports[0] as unknown[]).length, 500);
		// One entries read per subagent, of its newest entry alone: its message ends the search.
		assert.equal(double.reads.entries.length, 500);
		assert.deepEqual([...new Set(double.reads.limits)], [1]);
	});

	it("reads the 5 active subagents of 1,005 for the first report, an archived one only once it writes", async (t) => {
		const double = durableDouble(1005, 1000);
		for (let conversation = 2; conversation < 1007; conversation++) double.append(conversation, "done");
		const reports: { conversationId: number; archived?: boolean; lastEntryId: number; updatedAt?: number }[][] = [];
		const fixture = await testHost({
			address: Server(),
			kind: "worker",
			facets: [workerFacet({ harness: { durable: double.durable } as unknown as HarnessParts }), subagentsWorker],
			stubs: [
				[
					Subagents,
					() => ({
						report: ({ children }: { children: (typeof reports)[number] }) => {
							reports.push(children);
							return null;
						},
					}),
					["worker"],
				],
			],
		});
		t.after(() => fixture.close());
		await fixture.host.registry(Extensions, BACKGROUND_CONTEXT);
		await poll(() => reports.length >= 1, "the first report");
		const sorted = (values: readonly number[]) => values.toSorted((a, b) => a - b);
		const active = [1002, 1003, 1004, 1005, 1006];
		// Every subagent is listed; only the active ones are read (one conversation, one newest entry, one live document).
		assert.equal(reports[0]!.length, 1005);
		assert.equal(reports[0]!.filter((child) => child.archived).length, 1000);
		assert.deepEqual(sorted(double.reads.conversations), active);
		assert.deepEqual(sorted(double.reads.entries), active);
		assert.deepEqual(sorted(double.reads.live), active);
		// An archived one is reported without details: the server keeps the ones it has.
		assert.deepEqual(
			reports[0]!.find((child) => child.conversationId === 2),
			{
				name: "agent-2",
				conversationId: 2,
				model: "faux/faux-1",
				thinkingLevel: "off",
				tools: ["read"],
				lastEntryId: 0,
				archived: true,
			},
		);
		// An archived subagent writes (a team message): it is read once, then its details stay.
		await fixture.root(async (ctx) => {
			double.reset();
			double.write(500, "late", ctx);
		});
		await poll(() => reports.length >= 2, "the report after the archived one wrote");
		assert.deepEqual(sorted(double.reads.entries), [500, ...active]);
		assert.deepEqual(double.reads.live, [500]);
		const written = reports[1]!.find((child) => child.conversationId === 500)!;
		assert.ok(written.lastEntryId > 0 && written.updatedAt !== undefined);
		await fixture.root(async (ctx) => {
			double.reset();
			double.write(1002, "active", ctx);
		});
		await poll(() => reports.length >= 3, "the report after an active one wrote");
		assert.deepEqual(sorted(double.reads.entries), active);
		assert.deepEqual(
			reports[2]!.find((child) => child.conversationId === 500),
			written,
		);
	});
});
