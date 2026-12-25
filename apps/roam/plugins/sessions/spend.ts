// What the session spent, on its worker (`SessionSpend`): the reporter, which already observes every conversation it
// follows (one observer each), keeps each one's spend (`ConversationSpending`, read off the views it gets) and publishes
// the session's through `Spent` (`SpendPublisher`); `SessionSpend` serves that to the pages. Nothing is stored: a new
// worker publishes once it knows every conversation's spend, reading back once to a conversation's newest answer where
// the first view it observed held none. A page holding `SessionSpend` costs no read of Durable.

import {
	AssistantEntry,
	type Context,
	type FacetHost,
	type PiRoamPrincipal,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	admitBySessionAccess,
	type ConversationId,
	type ConversationView,
	type Cursor,
	type EntryRecord,
	UsageDoc,
	type UsageState,
	type WatchCall,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { SessionSpend, type Spend } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

/** The session's spend as the reporter publishes it: `null` until it knew every conversation's. */
export const Spent = sessionsPlugin.registry<Spend | null, Spend | null>("spent", { version: 1 });

/** Serves `Spent` (the reporter its one contributor) and `SessionSpend` over it on `host`. */
export function serveSpend(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Spent, { compose: (table) => table[0]?.value ?? null });
	host.serve(
		SessionSpend,
		(_params, _principal, _admitted, self) => {
			const spent = self.registry(Spent);
			return { spend: () => self.derive([spent], ([value]) => value) };
		},
		{ admit: admitBySessionAccess(SessionSpend) },
	);
}

/** One conversation's row of the session's spend. */
type ConversationSpend = Spend["conversations"][number];

/** Dollars spent, by kind (pi-ai's `Usage["cost"]`). */
type Costs = ConversationSpend["costs"];

/** A conversation's newest answer that sent a prompt (`null`: none; `"unknown"`: not found in what was read back). */
type Last = ConversationSpend["last"];

/** An answer: its entry and what it cost. */
type Answer = Exclude<Last, null | "unknown">;

/** A view's changes since the one before, as its observer gets them. */
export type ViewOps = Extract<WatchCall<ConversationView>, { kind: "value" }>["ops"];

/** No changes: a view taken whole (an attachment's). */
export const NO_OPS: ViewOps = [];

/**
 * How `ConversationSpending.recover` reads back: pages of 50 entries, at most 10 (a turn ends with an answer, so one
 * page mostly holds it; a long run of chat messages may not). Past them its newest answer stays unknown.
 */
const RECOVER_PAGE = 50;
const RECOVER_PAGES = 10;

/** No spend yet. */
const NO_COSTS: Costs = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

/** What the reporter keeps of one conversation's spend, from the views it observes. */
export class ConversationSpending {
	readonly #key: ConversationKey;
	readonly #id: ConversationId;
	/** Durable's `pi.usage` last summed: the same object until a commit records spend (a streamed partial sums none). */
	#ledger: Readonly<UsageState> | undefined;
	#costs: Costs = NO_COSTS;
	/**
	 * `undefined`: not looked for yet (no observed view held one; `recover` reads further back); `"unknown"`: `recover`
	 * found none in what it read, or failed (the next answer replaces it).
	 */
	#last: Last | undefined;
	/** Its row as the session's spend carries it (`undefined`: changed since, built again). */
	#row: ConversationSpend | undefined;

	constructor(key: ConversationKey, id: ConversationId) {
		this.#key = key;
		this.#id = id;
	}

	/** Whether its newest answer is known: seen in a view, or read back. */
	get known(): boolean {
		return this.#last !== undefined;
	}

	/**
	 * Records what `view` says of its spend: its ledger summed when Durable gave a new one, its newest answer if the
	 * window or the entries `ops` appended hold a newer one (a commit appending more than the window keeps splices some
	 * out of it); a window that starts the transcript holding none, none at all. Answers whether either changed.
	 */
	record(view: ConversationView, ops: ViewOps): boolean {
		let changed = false;
		// The view's documents are JSON by kind; `pi.usage`'s shape is Durable's `UsageState` (absent: nothing spent yet).
		const ledger = view.docs[UsageDoc.definition.kind] as Readonly<UsageState> | undefined;
		if (ledger !== this.#ledger) {
			this.#ledger = ledger;
			const costs = ledger === undefined ? NO_COSTS : costsOf(ledger);
			changed = !sameCosts(costs, this.#costs);
			this.#costs = costs;
		}
		const known = this.#last === undefined || this.#last === "unknown" ? null : this.#last;
		let newest = newestAnswer(view.entries, this.#id, known);
		for (const op of ops) {
			// Durable's view appends entries as one splice at `entries`' end (`harness/view.ts`).
			if (op[0] === "p" && op[1].length === 1 && op[1][0] === "entries")
				newest = newestAnswer(op[4] as unknown as readonly EntryRecord[], this.#id, newest);
		}
		if (newest !== known) {
			this.#last = newest;
			changed = true;
		} else if (this.#last === undefined && view.before === undefined) {
			// The window starts the transcript: it holds every answer there is, none.
			this.#last = null;
			changed = true;
		}
		if (changed) this.#row = undefined;
		return changed;
	}

	/**
	 * Reads back to its newest answer when no observed view held one, newest first, page by page until it finds one (at
	 * most `RECOVER_PAGES`): none in the whole history is none; none within the pages, or the read failing, unknown. Either
	 * way it is settled, so the session's spend is still published.
	 */
	async recover(harness: OpenHarness, context: Context): Promise<void> {
		if (this.#last !== undefined) return;
		let found: Last = "unknown";
		try {
			const conversation = await harness.durable.conversation(this.#id, context);
			let cursor: Cursor | undefined;
			for (let page = 0; conversation !== undefined && page < RECOVER_PAGES; page++) {
				const read = await conversation.entries({ order: "descending" }, RECOVER_PAGE, cursor, context);
				const newest = newestAnswer(read.items, this.#id, null);
				if (newest !== null || read.next === undefined) {
					found = newest;
					break;
				}
				cursor = read.next;
			}
		} finally {
			// A view that held one meanwhile is newer than what the read found.
			if (this.#last === undefined) {
				this.#last = found;
				this.#row = undefined;
			}
		}
	}

	/** Its row in the session's spend, named `name`: the same object while nothing changed. */
	row(name: string): ConversationSpend {
		if (this.#row?.name !== name)
			this.#row = { conversation: this.#key, name, costs: this.#costs, last: this.#last ?? null };
		return this.#row;
	}
}

/** What a ledger (Durable's `UsageState`) spent by kind: its models' and tools' buckets summed. */
function costsOf(ledger: Readonly<UsageState>): Costs {
	let input = 0;
	let output = 0;
	let cacheRead = 0;
	let cacheWrite = 0;
	let total = 0;
	for (const bucket of [ledger.models, ledger.tools]) {
		for (const { cost } of Object.values(bucket)) {
			input += cost.input;
			output += cost.output;
			cacheRead += cost.cacheRead;
			cacheWrite += cost.cacheWrite;
			total += cost.total;
		}
	}
	return { input, output, cacheRead, cacheWrite, total };
}

/** Whether two spends are the same, field by field. */
function sameCosts(a: Costs, b: Costs): boolean {
	return (
		a.total === b.total &&
		a.input === b.input &&
		a.output === b.output &&
		a.cacheRead === b.cacheRead &&
		a.cacheWrite === b.cacheWrite
	);
}

/**
 * The newest of `entries`' answers of conversation `id` itself (a fork's window holds its parent's too) newer than
 * `before`, else `before`. As the cache figure's newest request, an answer that sent no prompt (stopped or failed before
 * the provider counted any) is none.
 */
function newestAnswer(entries: readonly EntryRecord[], id: ConversationId, before: Answer | null): Answer | null {
	let newest = before;
	for (const entry of entries) {
		if (!AssistantEntry.is(entry) || entry.conversationId !== id) continue;
		if (newest !== null && entry.id <= newest.entry) continue;
		const answer = entry.model?.[0];
		if (answer?.role !== "assistant") continue;
		const { usage } = answer;
		if (usage.input + usage.cacheRead + usage.cacheWrite > 0) newest = { entry: entry.id, cost: usage.cost.total };
	}
	return newest;
}

/**
 * Publishes the session's spend to `Spent` once the caller returned (never inside an observer's `advance`), one
 * publication for the changes of the same task, and none that changes nothing.
 */
export class SpendPublisher {
	readonly #spent: Writable<Spend | null>;
	readonly #context: Context;
	#queued = false;
	#closed = false;
	#published: Spend | undefined;

	constructor(spent: Writable<Spend | null>, context: Context) {
		this.#spent = spent;
		this.#context = context;
	}

	/** Publishes what `now` answers soon; `undefined` keeps what was published before (a partial sum never shows). */
	queue(now: () => Spend | undefined): void {
		if (this.#queued) return;
		this.#queued = true;
		queueMicrotask(() => {
			this.#queued = false;
			// Its reporter ended meanwhile (its spell aborted before `close` ran): nothing more from it.
			if (this.#closed || this.#context.abortSignal?.aborted === true) return;
			const spend = now();
			if (spend === undefined || sameSpend(this.#published, spend)) return;
			this.#published = spend;
			this.#spent.set(spend);
		});
	}

	/** Publishes nothing more. */
	close(): void {
		this.#closed = true;
	}
}

/** Whether `spend` says what `before` said: the same main conversation and the same rows (`row` keeps them). */
function sameSpend(before: Spend | undefined, spend: Spend): boolean {
	return (
		before !== undefined &&
		before.main === spend.main &&
		before.conversations.length === spend.conversations.length &&
		before.conversations.every((row, index) => row === spend.conversations[index])
	);
}
