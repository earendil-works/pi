// The reporter alone (`reporter.ts`), with a harness and an agent thing the test plays: a conversation is reported
// once observed, never with an idle stand-in; a change before the attachment answered wins over the attachment's view;
// an observer's `advance` only records (no harness call inside it); a streamed partial sends nothing and resolves no
// location; locations are read again only after a move (a settings change), not when a run starts; a conversation
// whose attachment failed is followed again at the next settings change; whether a task can run is in a whole report,
// then sent only when it changes; a change made while a report fails is sent once more.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type Reference, type RegistryValue } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationView, LiveState, WatchCall } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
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
		readonly subagents?: boolean;
		/** The report's answer, or a failure. */
		readonly answer?: () => Promise<{ readonly kind: "applied" }>;
	} = {},
) {
	const reports: Report[] = [];
	const reads: ConversationKey[] = [];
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
				const owner = id === 1 ? undefined : {};
				return { value: viewOf(options.initial?.(id) ?? IDLE, owner), detach() {} };
			},
		},
	} as unknown as OpenHarness;
	const reporter = new Reporter(own, settings, context);
	reporter.attach(harness);
	const advance = (id: number, live: LiveState) =>
		observers
			.get(id)!
			.advance({ kind: "value", value: viewOf(live, id === 1 ? undefined : {}), ops: [], retired: false });
	return {
		reporter,
		reports,
		reads,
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
