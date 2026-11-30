// Lists over an ordered source (ERNDL-1317, D231, D232; design §11 "Lists over an ordered source"):
// `self.list(name, ref.rows, { first })`, a reference's ordered member a screen loads more of. Its value is
// `{ rows, moreAfter }`: the source's rows from the start of its order through the list's end, or all of them while it
// has none (`ordered-window.ts`); `moreAfter` is exact. A loaded row leaves only when it left the source or moved behind
// the end; `more` reads the source's current rows at its call. The object keeps the end across its attempts, and a
// provider's restart opens its successor's source through it.

import { awaitWithContext, type Context } from "../context/index.ts";
import type { JsonValue } from "../json.ts";
import { type Batch, type FramedOwner, FramedSource } from "../state/internal.ts";
import type { ListKeeping, ListMemory } from "./list.ts";
import { ListRequests, type OrderedRead, sameRead } from "./list-requests.ts";
import type { ReferenceOrdered } from "./ordered-member.ts";
import type { OrderedSource } from "./ordered-source.ts";
import { type OrderedChange, OrderedWindow, type OrderedWindowOwner } from "./ordered-window.ts";
import type { Reading } from "./query-reader.ts";

/** Nothing kept: a list before its first value, or paused. */
const NO_MEMORY: ListMemory = { kind: "none" };

/** A list's value: its rows, and whether rows follow them. */
type ListValue = { readonly rows: JsonValue[]; readonly moreAfter: boolean };

/**
 * A list over an ordered member as a JSON source, read as a reader reads (`Reading`): each `read` opens a window on the
 * source the member resolves to now, from the kept end when it is the same read (the provider object, the member and
 * its order: a restart shows the rows through it, exactly), else a first page; the list switches in one frame once the
 * window has its first value.
 */
export class OrderedList extends FramedSource implements Reading<OrderedSource>, OrderedWindowOwner {
	/** Its name in its object (`self.list(name, …)`). */
	readonly name: string;
	readonly #first: number;
	readonly #member: ReferenceOrdered;
	/** What it reads: the provider object, the member and its order (a kept end is a position of it). */
	readonly #read: OrderedRead;
	/** What its object keeps of it; set each time it shows rows. */
	readonly #kept: { memory: ListMemory };
	/** Whether its attempt still serves (not sealed): a pause forgets the kept end only then (a successor reads it). */
	readonly #serving: () => boolean;
	/** The window its value is of, and the one that replaces it once it has rows. */
	#current: OrderedWindow | undefined;
	#next: OrderedWindow | undefined;
	/** Its `more` requests: what they were asked of, and what its windows took. */
	readonly #requests = new ListRequests();
	/** Whether what it reads stopped serving and no read replaced it since (`retire`): a `more` is the next window's. */
	#retired = false;
	/** Resolves the `read` that opened the pending window once that window settled (rows, a failure, its retirement). */
	#settled: PromiseWithResolvers<void> | undefined;

	constructor(batch: Batch, owner: FramedOwner, member: ReferenceOrdered, kept: ListKeeping) {
		super(batch, owner);
		this.name = kept.name;
		this.#member = member;
		this.#first = kept.first;
		this.#kept = kept.memory;
		this.#serving = kept.serving;
		this.#read = { kind: "ordered", provider: member.provider, member: member.member, order: member.data };
	}

	/**
	 * Reads `source` from now on: a window from the kept end when the object kept one of the same read, else a first
	 * page, with the requests asked of the same read (`ListRequests.reading`). The list shows its previous rows until
	 * the window has rows, then switches in one frame. Resolves once the window settled.
	 */
	read(source: OrderedSource, context: Context): Promise<void> {
		if (this.detached) return Promise.resolve();
		this.#retired = false;
		this.#next?.close();
		this.#settle();
		const read = this.#read;
		const asked = this.#requests.reading(read);
		const memory = this.#kept.memory;
		const from =
			memory.kind === "ordered" && sameRead(memory.read, read)
				? ({ kind: "end", end: memory.end } as const)
				: ({ kind: "first" } as const);
		const window = new OrderedWindow(source, read.order, this.#first, from, asked, this, context);
		this.#next = window;
		const settled = Promise.withResolvers<void>();
		this.#settled = settled;
		this.batch.within(() => window.open(), context);
		return settled.promise;
	}

	/**
	 * What it should read cannot be read (its provider failed or ended): a failed member with its last rows. Its windows
	 * close; the `more` calls waiting reject, their requests staying for a window of the same read.
	 */
	fail(error: unknown, context: Context): void {
		if (this.detached) return;
		this.#requests.failed(error);
		this.#closeWindows();
		this.#retired = false;
		this.batch.within(() => this.failWith(error), context);
	}

	/** What it reads stopped serving: its windows close, its value, kept end and requests stay for the next window. */
	retire(): void {
		this.#closeWindows();
		this.#retired = true;
	}

	/**
	 * Nothing follows it (ERNDL-1242; list design D3): its windows close (its source lets go of its runtime when no other
	 * list reads it), its requests drop (waiting `more` calls answer `null`), its object keeps no end and its value goes.
	 */
	pause(): void {
		if (this.detached) return;
		this.#closeWindows();
		this.#requests.ended();
		if (this.#serving()) this.#kept.memory = NO_MEMORY;
		this.vacate();
	}

	/** Its attempt ended: its windows close, reads throw `error`, its watches end. */
	detach(error: Error): void {
		this.#closeWindows();
		this.#requests.ended();
		this.end(error);
	}

	/**
	 * Asks for `first` rows more behind the end and resolves once the list shows them, read from the source's current
	 * rows at the call (its place among the commits is its call, D77). Asked while no window can read it yet (a window
	 * opening, the provider restarting), it is the next window's, read when that one has rows. A list that failed rejects:
	 * with an end its request stays for the value that heals it, without one it asks nothing. A list without an end, or
	 * paused, answers at once. The caller's wait ends with `context`.
	 */
	more(context: Context): Promise<null> {
		return awaitWithContext(this.#ask(context), context);
	}

	async #ask(context: Context): Promise<null> {
		const next = this.#next;
		const window = next ?? this.#current;
		if (this.#retired || window?.retired === true) {
			await this.#requests.askNext();
			return null;
		}
		if (window === undefined) return null;
		if (next !== undefined) {
			const shown = this.#requests.ask();
			next.ask();
			await shown;
			return null;
		}
		const failure = this.failure;
		if (failure !== undefined) {
			if (window.end === undefined) throw failure.error;
			const shown = this.#requests.ask();
			window.ask();
			// Rejected now, its request kept: the value that heals the list reads its page.
			this.#requests.failed(failure.error);
			await shown;
			return null;
		}
		if (window.end === undefined) return null;
		const shown = this.#requests.ask();
		this.batch.within(() => window.ask(), context);
		// Read at once: kept and served also when no row came (its end went, the value stays).
		this.#keep(window);
		this.#requests.shown(window.took);
		await shown;
		return null;
	}

	/**
	 * A window's rows changed inside a batch: a pending one becomes current (the window before it closes: never rows of
	 * two sources); the current one's make the value, and, while no other window is pending, the end the object keeps
	 * and the requests served.
	 */
	shown(window: OrderedWindow, change: OrderedChange): void {
		if (this.detached) return;
		if (window === this.#next) {
			this.#current?.close();
			this.#next = undefined;
			this.#current = window;
			this.#settle();
		} else if (window !== this.#current) return;
		const rows = window.rows!;
		const value: ListValue = { rows, moreAfter: window.moreAfter };
		if (change.kind === "ops" && this.ready) this.update(value, change.ops);
		else this.set(value);
		// The requests are a pending window's while one is: this one's rows neither serve them nor move the kept end.
		if (this.#next !== undefined) return;
		this.#keep(window);
		this.#requests.shown(window.took);
	}

	/**
	 * A window's source failed inside a batch: the list fails with its last rows (its source reported the failure once,
	 * not each list), the waiting calls reject and their requests stay. A pending window's failure fails the list too:
	 * the previous target's window closes, it may not heal it.
	 */
	failed(window: OrderedWindow, error: unknown): void {
		if (this.detached) return;
		if (window === this.#next) {
			this.#current?.close();
			this.#next = undefined;
			this.#current = window;
			this.#settle();
		} else if (window !== this.#current) return;
		if (this.#next === undefined) this.#requests.failed(error);
		this.quiet();
		this.failWith(error);
	}

	/** A window's source retired (its attempt ended): the list keeps its rows; a `more` is the next window's. */
	retired(window: OrderedWindow): void {
		if (window === this.#next) this.#settle();
	}

	/** Closes its windows; its value stays. */
	#closeWindows(): void {
		this.#current?.close();
		this.#next?.close();
		this.#next = undefined;
		this.#current = undefined;
		this.#settle();
	}

	/** The pending read settled (or was overtaken): it resolves. */
	#settle(): void {
		const settled = this.#settled;
		this.#settled = undefined;
		settled?.resolve();
	}

	/** Keeps `window`'s end as what the object restores; a new memory only when it changed. */
	#keep(window: OrderedWindow): void {
		const memory = this.#kept.memory;
		if (memory.kind === "ordered" && memory.end === window.end && sameRead(memory.read, this.#read)) return;
		this.#kept.memory = { kind: "ordered", read: this.#read, end: window.end };
	}
}
