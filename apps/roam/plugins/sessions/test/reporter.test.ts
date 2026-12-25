// The reporter alone (`reporter.ts`), with a harness and an agent thing the test plays: a conversation is reported
// once observed, never with an idle stand-in; a change before the attachment answered wins over the attachment's view;
// an observer's `advance` only records (no harness call inside it); a streamed partial sends nothing and resolves no
// location; locations are read again only after a move (a settings change), not when a run starts; a conversation
// whose attachment failed is followed again at the next settings change; whether a task can run is in a whole report,
// then sent only when it changes; a change made while a report fails is sent once more; the session's spend is
// published once every conversation was observed, each by kind with its newest answer, and not for a view that
// changed none of it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type Reference,
	type RegistryValue,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationView, LiveState, WatchCall } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Spend } from "../contract.ts";
import type { OwnAgent, Report } from "../own.ts";
import { Reporter } from "../reporter.ts";

const MAIN = "1" as ConversationKey;
const SUB = "2" as ConversationKey;
const BUSY: LiveState = { run: { turns: 1 }, generation: {} } as unknown as LiveState;
const IDLE: LiveState = {};

/** A conversation's view with `live` as its run (`owner`: a subagent's). */
function viewOf(live: LiveState, owner?: object): ConversationView {
	return {
		conversation: owner === undefined ? {} : { owner },
		entries: [],
		docs: { "pi.live": live },
	} as unknown as ConversationView;
}

type Observer = { advance(call: WatchCall<ConversationView>): void };

/** A reporter over a harness the test plays: each conversation's attachment answers as `attach` says. */
function started(
	options: {
		readonly initial?: (key: number) => LiveState;
		/** Calls `advance` before the attachment answers (a commit adopted meanwhile: Durable §9.1). */
		readonly early?: (key: number) => LiveState | undefined;
		/** The attachment of conversation `key` fails. */
		readonly fails?: (key: number) => boolean;
		/** The attachment of conversation `key` answers once this resolves. */
		readonly held?: (key: number) => Promise<void> | undefined;
		readonly subagents?: boolean;
		/** The report's answer, or a failure. */
		readonly answer?: () => Promise<{ readonly kind: "applied" }>;
		/** Conversation `key`'s first view, in place of an idle one without entries. */
		readonly first?: (key: number) => ConversationView | undefined;
		/** Conversation `key`'s newest entries, newest first, as a read back gets them. */
		readonly history?: (key: number) => readonly object[];
		readonly context?: Context;
	} = {},
) {
	const reports: Report[] = [];
	const reads: ConversationKey[] = [];
	const readBack: number[] = [];
	const observers = new Map<number, Observer>();
	let inside = false;
	let readsInside = 0;
	/** Durable's `wake().active` as the harness publishes it: the test sets it, the reporter's watch is told. */
	let told: (() => Promise<void>) | undefined;
	const active = {
		value: false,
		watch: async () => ({
			start(listener: () => Promise<void>) {
				told = listener;
			},
			stop() {},
		}),
	};
	const own = {
		report: async (report: Report) => {
			reports.push(report);
			return options.answer === undefined ? { kind: "applied" as const } : options.answer();
		},
		state: { value: { kind: "live" } },
	} as unknown as Reference<typeof OwnAgent>;
	const spends: (Spend | null)[] = [];
	const spent = { set: (value: Spend | null) => spends.push(value) } as unknown as Writable<Spend | null>;
	const conversations = new Map(options.subagents === false ? [] : [[SUB, { name: "helper" }]]);
	const settings = {
		value: { known: true, ended: false, main: MAIN, model: null, location: null, conversations },
	} as unknown as RegistryValue<SessionSettings | undefined | null>;
	const harness = {
		closing: false,
		location: async (key: ConversationKey) => {
			if (inside) readsInside++;
			reads.push(key);
			return { machine: "m", folder: "/w" };
		},
		deadline: { value: {}, watch: async () => ({ start() {}, stop() {} }) },
		active,
		durable: {
			observeConversation: async (id: number, observer: Observer) => {
				const wrapped = {
					advance(call: WatchCall<ConversationView>) {
						inside = true;
						try {
							observer.advance(call);
						} finally {
							inside = false;
						}
					},
				};
				observers.set(id, wrapped);
				if (options.fails?.(id) === true) throw new Error(`conversation ${id} refused`);
				const early = options.early?.(id);
				if (early !== undefined) wrapped.advance({ kind: "value", value: viewOf(early), ops: [], retired: false });
				// The attachment completes on Durable's line, later than the reporter's first pass begins.
				await setImmediate();
				await options.held?.(id);
				const owner = id === 1 ? undefined : {};
				return { value: options.first?.(id) ?? viewOf(options.initial?.(id) ?? IDLE, owner), detach() {} };
			},
			conversation: async (id: number) => ({
				// Pages of `limit` entries, newest first, the cursor the next page's start.
				entries: async (_query: object, limit: number, cursor: number | undefined) => {
					readBack.push(id);
					const history = options.history?.(id) ?? [];
					const start = cursor ?? 0;
					const next = start + limit < history.length ? start + limit : undefined;
					return { items: history.slice(start, start + limit), next };
				},
			}),
		},
	} as unknown as OpenHarness;
	const reporter = new Reporter(own, settings, spent, options.context ?? context);
	reporter.attach(harness);
	const advance = (id: number, live: LiveState) =>
		observers
			.get(id)!
			.advance({ kind: "value", value: viewOf(live, id === 1 ? undefined : {}), ops: [], retired: false });
	return {
		reporter,
		reports,
		reads,
		spends,
		observers,
		readBack,
		harness,
		advance,
		readsInside: () => readsInside,
		setActive: (value: boolean) => {
			active.value = value;
			void told?.();
		},
	};
}

/** Lets the reporter's pass run to its end. */
async function settle(): Promise<void> {
	for (let i = 0; i < 10; i++) await setImmediate();
}

describe("the reporter's observations", () => {
	// Page audit round 2 (sessions-subagents-1 R1): it reported idle, then busy.
	it("reports an already busy main conversation busy in its first report, never an idle stand-in first", async () => {
		const { reports } = started({ initial: (key) => (key === 1 ? BUSY : IDLE) });
		await settle();
		assert.deepEqual(
			reports.map((report) => report.run?.kind),
			["busy"],
		);
		assert.equal(reports[0]!.kind, "whole");
		assert.equal(reports[0]!.busy, 1);
	});

	// R2: the attachment's older view put busy back after the change to idle.
	it("takes a change that came before the attachment answered over the attachment's older view", async () => {
		const { reports } = started({ initial: () => BUSY, early: (key) => (key === 1 ? IDLE : undefined) });
		await settle();
		assert.equal(reports.findLast((report) => report.run !== undefined)?.run?.kind, "idle");
	});

	// R3: `advance` sent at once, and the pass called the harness before its first await.
	it("only records in advance: the harness is read after the observer returned", async () => {
		const { advance, readsInside, reports } = started();
		await settle();
		advance(1, BUSY);
		assert.equal(readsInside(), 0);
		await settle();
		assert.equal(readsInside(), 0);
		assert.equal(reports.at(-1)?.run?.kind, "busy");
	});

	// R3: each partial resolved every conversation's location, archived ones too.
	it("sends nothing for a streamed partial and resolves no location for it", async () => {
		const { advance, reads, reports } = started({ initial: () => BUSY });
		await settle();
		reads.length = 0;
		reports.length = 0;
		advance(1, { ...BUSY, generation: { message: "partial" } } as unknown as LiveState);
		await settle();
		assert.equal(reports.length, 0);
		assert.deepEqual(reads, []);
	});

	it("resolves locations again after a settings change only, not when a run starts", async () => {
		const { advance, reads, reporter } = started();
		await settle();
		assert.deepEqual([...reads].sort(), [MAIN, SUB]);
		reads.length = 0;
		advance(1, BUSY);
		await settle();
		assert.deepEqual(reads, [], "a run started: where it works is the settings'");
		reporter.sync();
		await settle();
		assert.deepEqual([...reads].sort(), [MAIN, SUB], "a move");
	});

	it("follows a conversation whose attachment failed again at the next settings change; the others report meanwhile", async () => {
		let refuse = true;
		const { reports, reporter } = started({ fails: (key) => key === 2 && refuse });
		await settle();
		assert.deepEqual(
			reports.map((report) => report.conversations?.map(({ conversation }) => conversation)),
			[[MAIN]],
		);
		refuse = false;
		reporter.sync();
		await settle();
		assert.deepEqual(
			reports.at(-1)?.conversations?.map(({ conversation }) => conversation),
			[SUB],
		);
	});

	it("sends whether a task can run in a whole report, then only when it changes", async () => {
		const { reports, setActive, advance } = started();
		await settle();
		assert.deepEqual(
			reports.map((report) => [report.kind, report.active]),
			[["whole", false]],
		);
		// A compaction asked by hand on the idle conversation: a task, no run.
		setActive(true);
		await settle();
		assert.deepEqual(
			reports.map((report) => [report.kind, report.active]),
			[
				["whole", false],
				["changes", true],
			],
		);
		advance(1, BUSY);
		await settle();
		assert.equal(reports.at(-1)?.active, undefined, "a run's change leaves an unchanged `active` out");
		setActive(false);
		await settle();
		assert.equal(reports.at(-1)?.active, false);
	});

	// R3: a change while a report failed waited for the next change.
	it("sends a change made while a report failed once more, and stops on a lasting failure", async () => {
		let failing = true;
		let calls = 0;
		const gate = Promise.withResolvers<void>();
		const { advance, reports } = started({
			subagents: false,
			answer: async () => {
				calls++;
				if (calls === 1) await gate.promise;
				if (failing) throw new Error("refused");
				return { kind: "applied" };
			},
		});
		await setImmediate();
		// The first report is out; a change comes, and the report fails.
		advance(1, BUSY);
		gate.resolve();
		await settle();
		assert.equal(calls, 2, "the change was sent once more, then the pass ended");
		failing = false;
		await settle();
		assert.equal(calls, 2, "no retry loop");
		assert.equal(reports.at(-1)?.run?.kind, "busy");
	});
});

/** A usage bucket of pi-ai's shape costing `total` dollars: a tenth input, half output, the rest cache reads. */
function usage(total: number) {
	return { cost: { input: total / 10, output: total / 2, cacheRead: (total * 2) / 5, cacheWrite: 0, total } };
}

/** An answer entry `id` of conversation `of` costing `cost`, its request sending `prompt` tokens. */
function answerEntry(id: number, of: number, cost: number, prompt = 100) {
	const message = {
		role: "assistant",
		content: [],
		timestamp: id,
		usage: { input: prompt, cacheRead: 0, cacheWrite: 0, cost: { total: cost } },
	};
	return { id, conversationId: of, kind: "pi.assistant", model: [message] };
}

/**
 * Conversation `of`'s view holding `entries`, its `pi.usage` holding `ledger` (`owner`: a subagent's), the entry before
 * its window `before` (absent: it starts the transcript).
 */
function spendView(of: number, entries: readonly object[], ledger?: object, before?: number): ConversationView {
	return {
		conversation: of === 1 ? {} : { owner: {} },
		entries,
		...(before === undefined ? {} : { before }),
		docs: { "pi.live": IDLE, ...(ledger === undefined ? {} : { "pi.usage": ledger }) },
	} as unknown as ConversationView;
}

/** Delivers `view` to conversation `id`'s observer, as a commit appending `appended` does. */
function deliver(
	observers: ReadonlyMap<number, Observer>,
	id: number,
	view: ConversationView,
	appended: readonly object[] = [],
): void {
	const ops = appended.length === 0 ? [] : [["p", ["entries"], 0, 0, appended]];
	observers.get(id)!.advance({ kind: "value", value: view, ops: ops as never, retired: false });
}

const NOTHING = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

describe("the session's spend", () => {
	it("is published once every conversation was observed, each by kind with its newest answer", async () => {
		const { spends, observers } = started();
		await settle();
		assert.deepEqual(spends, [
			{
				main: MAIN,
				conversations: [
					{ conversation: MAIN, name: "main", costs: NOTHING, last: null },
					{ conversation: SUB, name: "helper", costs: NOTHING, last: null },
				],
			},
		]);
		// The subagent's response is committed: a model's and a tool's bucket, summed.
		deliver(
			observers,
			2,
			spendView(2, [answerEntry(7, 2, 0.5)], { models: { a: usage(20) }, tools: { t: usage(10) } }),
		);
		await settle();
		assert.equal(spends.length, 2);
		assert.deepEqual(spends[1]!.conversations[1], {
			conversation: SUB,
			name: "helper",
			costs: { input: 3, output: 15, cacheRead: 12, cacheWrite: 0, total: 30 },
			last: { entry: 7, cost: 0.5 },
		});
		assert.equal(spends[1]!.conversations[0], spends[0]!.conversations[0], "an unchanged row is the same object");
	});

	it("publishes nothing for a view or a settings change that changed no spend", async () => {
		const { spends, advance, reporter } = started();
		await settle();
		const published = spends.length;
		advance(1, BUSY);
		advance(1, { ...BUSY, generation: { message: "partial" } } as unknown as LiveState);
		reporter.sync();
		await settle();
		assert.equal(spends.length, published);
	});

	it("waits for a conversation not observed yet: no partial sum", async () => {
		const gate = Promise.withResolvers<void>();
		const { spends, reports } = started({ held: (key) => (key === 2 ? gate.promise : undefined) });
		await settle();
		assert.equal(spends.length, 0, "the subagent is not observed yet");
		assert.deepEqual(reports, [], "nor reported");
		gate.resolve();
		await settle();
		assert.deepEqual(
			spends.map((spend) => spend?.conversations.map(({ conversation }) => conversation)),
			[[MAIN, SUB]],
		);
	});

	// Review: a refused attachment left main alone in the spend, published as the session's.
	it("publishes no partial sum while a named conversation can't be followed", async () => {
		const { spends, observers } = started({ fails: (key) => key === 2 });
		await settle();
		deliver(observers, 1, spendView(1, [answerEntry(3, 1, 1)], { models: { a: usage(1) }, tools: {} }));
		await settle();
		assert.equal(spends.length, 0);
	});

	// Review: a change queued as the harness went published the conversations left, none.
	it("keeps the last complete spend once the harness went", async () => {
		const { spends, observers, reporter } = started();
		await settle();
		assert.equal(spends.length, 1);
		deliver(observers, 1, spendView(1, [answerEntry(3, 1, 1)], { models: { a: usage(1) }, tools: {} }));
		reporter.attach(undefined);
		await settle();
		assert.equal(spends.length, 1);
	});

	// Review: an answer that sent nothing displaced the last one; a fork's window holds its parent's answers.
	it("takes the newest answer of the conversation itself that sent a prompt", async () => {
		const { spends, observers } = started();
		await settle();
		deliver(observers, 2, spendView(2, [answerEntry(4, 1, 1), answerEntry(5, 2, 0.25)]));
		deliver(observers, 2, spendView(2, [answerEntry(6, 2, 0, 0)]));
		await settle();
		assert.deepEqual(spends.at(-1)!.conversations[1]!.last, { entry: 5, cost: 0.25 });
	});

	// Review: a new worker's first view holds only the newest entry; an input there lost the conversation's answer.
	it("reads back to the newest answer when the first view held none, page by page, and publishes after it", async () => {
		const chat = Array.from({ length: 70 }, (_, index) => ({ id: 100 - index, conversationId: 1, kind: "pi.user" }));
		const { spends, readBack } = started({
			first: (key) => spendView(key, [{ id: 100, conversationId: key, kind: "pi.user", model: [] }], undefined, 99),
			history: (key) => (key === 1 ? [...chat, answerEntry(8, 1, 0.75)] : []),
		});
		await settle();
		assert.deepEqual([...readBack].sort(), [1, 1, 2], "two pages of main's, the subagent's one");
		assert.deepEqual(
			spends.map((spend) => spend?.conversations.map(({ last }) => last)),
			[[{ entry: 8, cost: 0.75 }, null]],
		);
	});

	// Review: a read back that gave up, or failed, said "none" though an answer may be further back.
	it("records the newest answer as unknown where the read back gave up, none where it read everything", async () => {
		const chat = Array.from({ length: 600 }, (_, index) => ({
			id: 1000 - index,
			conversationId: 1,
			kind: "pi.user",
		}));
		const { spends, readBack } = started({
			first: (key) =>
				spendView(key, [{ id: 1000, conversationId: key, kind: "pi.user", model: [] }], undefined, 999),
			history: (key) => (key === 1 ? chat : [{ id: 3, conversationId: 2, kind: "pi.user" }]),
		});
		await settle();
		assert.equal(readBack.filter((key) => key === 1).length, 10, "main's: ten pages, then it gave up");
		assert.deepEqual(
			spends.map((spend) => spend?.conversations.map(({ last }) => last)),
			[["unknown", null]],
		);
	});

	// Review: a fresh conversation read its history back, though its first view held all of it.
	it("reads nothing back when the first view starts the transcript", async () => {
		const { readBack, spends } = started();
		await settle();
		assert.deepEqual(readBack, []);
		assert.equal(spends.length, 1);
	});

	// Review: a commit appending more than the window keeps splices its answer out before the observer sees the window.
	it("counts an answer a commit appended, also one its window no longer holds", async () => {
		const { spends, observers } = started();
		await settle();
		const queued = { id: 6, conversationId: 2, kind: "pi.user" };
		deliver(observers, 2, spendView(2, [queued], undefined, 5), [answerEntry(5, 2, 3), queued]);
		await settle();
		assert.deepEqual(spends.at(-1)!.conversations[1]!.last, { entry: 5, cost: 3 });
	});

	it("reads nothing back when the first view held an answer", async () => {
		const { readBack } = started({ first: (key) => spendView(key, [answerEntry(key + 10, key, 0.1)]) });
		await settle();
		assert.deepEqual(readBack, []);
	});

	// Review: a publication queued before the reporter's spell was aborted ran after it.
	it("publishes nothing once its context was aborted", async () => {
		const controller = new AbortController();
		const { spends, reporter } = started({ context: { ...context, abortSignal: controller.signal } });
		reporter.sync();
		controller.abort();
		await settle();
		assert.equal(spends.length, 0);
	});
});
