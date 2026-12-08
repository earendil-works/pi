// The `more` requests of a list (decision "A list is its query's rows through one end", ERNDL-1177): how many were
// asked and taken, what they were asked of, and the calls waiting for theirs. A request belongs to the read it was
// asked of: a new window of the same read (a binding changed, the provider restarted with the same query, or the same
// ordered source's provider restarted) takes it over, a window of another read drops it; one asked while no window
// could take it (its provider retired, its successor not bound) belongs to whatever window comes next.

import { type OrderedData, type OrderedEnd, sameOrder } from "../contracts/internal.ts";
import type { Position } from "../store/read-plan.ts";
import type { Order } from "../store/sql.ts";
import type { NamedTarget, QueryIdentity } from "./named-query.ts";

/** What a list reads: a named query (`QueryRead`) or an ordered member (`OrderedRead`). */
export type ReadKey = QueryRead | OrderedRead;

/** What a list over a named query reads: the query (by its reader's path), its table, order and arguments' canonical JSON. */
export type QueryRead = {
	readonly kind: "query";
	readonly query: QueryIdentity;
	readonly table: string;
	readonly order: Order;
	readonly args: string;
};

/**
 * What a list over an ordered member reads (ERNDL-1317): the provider object and the reference's member it read it
 * through, the member's effective order, and the identity of the input its source's rows are of
 * (`self.ordered(over, attach)`, ERNDL-1399: a token per input of that source, so a provider's restart opens a first
 * page; `undefined` for a source of no input, whose kept end a provider's restart keeps).
 */
export type OrderedRead = {
	readonly kind: "ordered";
	readonly provider: string;
	readonly member: string;
	readonly order: OrderedData;
	readonly input: object | undefined;
};

/** What `target`, read as `query`, is (`QueryRead`). */
export function readKeyOf(target: NamedTarget, query: QueryIdentity): QueryRead {
	const { table, query: built } = target.spec;
	return { kind: "query", query, table, order: built.order, args: target.sharing.args };
}

/** Whether `a` and `b` read the same rows in the same order: an end of one is a position of the other. */
export function sameRead(a: ReadKey, b: ReadKey): boolean {
	switch (a.kind) {
		case "query":
			return b.kind === "query" && sameQueryRead(a, b);
		case "ordered":
			return (
				b.kind === "ordered" &&
				a.provider === b.provider &&
				a.member === b.member &&
				a.input === b.input &&
				sameOrder(a.order, b.order)
			);
	}
}

function sameQueryRead(a: QueryRead, b: QueryRead): boolean {
	return (
		a.query.provider === b.query.provider &&
		a.query.member === b.query.member &&
		a.query.name === b.query.name &&
		a.table === b.table &&
		a.args === b.args &&
		a.order.direction === b.order.direction &&
		a.order.columns.length === b.order.columns.length &&
		a.order.columns.every((name, at) => b.order.columns[at] === name)
	);
}

/**
 * An end a list kept, and what it is a position of: a named query's (its order columns' values) or an ordered
 * member's (its effective order's values, `OrderedEnd`); `undefined`: it showed every row.
 */
export type KeptEnd =
	| { readonly kind: "query"; readonly read: QueryRead; readonly end: Position | undefined }
	| { readonly kind: "ordered"; readonly read: OrderedRead; readonly end: OrderedEnd | undefined };

/**
 * A list's requests: numbered in the order asked; those through `#served` were taken (or dropped). The latest window
 * (the pending one, else the current one) is the one they are asked of; its runs count what they took from its
 * opening (`#base`).
 */
export class ListRequests {
	#requested = 0;
	#served = 0;
	/** How many of the requests not served were asked while no window could take them: the next window's. */
	#forSuccessor = 0;
	/** What the requests not served were asked of; `undefined` before the first window. */
	#asking: ReadKey | undefined;
	/** `#served` when the latest window opened: its runs count what they took from there. */
	#base = 0;
	/** The calls waiting for their request, in order; made by the first. */
	#waiting: PromiseWithResolvers<void>[] | undefined;
	/** The number of the request the first waiting call asked. */
	#firstWaiting = 0;

	/**
	 * A new window reads `read` from now on: the requests asked of the same read, and those asked of whatever came
	 * next, are its; the others drop (their calls go on). How many it opens with.
	 */
	reading(read: ReadKey): number {
		const outstanding = this.#requested - this.#served;
		const asking = this.#asking;
		const kept =
			asking !== undefined && sameRead(asking, read) ? outstanding : Math.min(this.#forSuccessor, outstanding);
		this.#serve(this.#requested - kept);
		this.#forSuccessor = 0;
		this.#asking = read;
		this.#base = this.#served;
		return kept;
	}

	/** One request of the latest window; resolves once the list shows its rows, rejects when the list fails first. */
	ask(): Promise<void> {
		this.#requested++;
		return this.#wait();
	}

	/** One request while no window can take it (its provider retired): the next window's, whatever it reads. */
	askNext(): Promise<void> {
		this.#forSuccessor++;
		return this.ask();
	}

	/** The latest window's runs took `took` requests since it opened, and the list shows their rows. */
	shown(took: number): void {
		this.#serve(this.#base + took);
	}

	/**
	 * The list failed: the calls waiting reject with `error` (their rows are not shown); their requests stay, for the
	 * run that heals the list, or a window of the same read.
	 */
	failed(error: unknown): void {
		const waiting = this.#waiting;
		if (waiting === undefined) return;
		this.#firstWaiting += waiting.length;
		this.#waiting = undefined;
		for (const call of waiting) call.reject(error);
	}

	/** The list ended (or paused): every request drops, the calls waiting go on; it keeps nothing of what it read. */
	ended(): void {
		this.#forSuccessor = 0;
		this.#serve(this.#requested);
		this.#asking = undefined;
	}

	#wait(): Promise<void> {
		const call = Promise.withResolvers<void>();
		if (this.#waiting === undefined || this.#waiting.length === 0) this.#firstWaiting = this.#requested;
		this.#waiting ??= [];
		this.#waiting.push(call);
		return call.promise;
	}

	/** The requests through `served` were taken (or dropped): the calls waiting for them go on. */
	#serve(served: number): void {
		if (served > this.#served) this.#served = served;
		const waiting = this.#waiting;
		if (waiting === undefined) return;
		while (waiting.length > 0 && this.#firstWaiting <= this.#served) {
			waiting.shift()!.resolve();
			this.#firstWaiting++;
		}
	}
}
