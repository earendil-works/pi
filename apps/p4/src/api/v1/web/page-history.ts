// The page's history, one owner per page (target §21 "Back, reload, links"): every move of the history (a route's push
// or replace, the entry of a stack of sheets pushed or left) goes through `PageHistory`, made when it is asked. One
// thing waits: a traversal is asynchronous in every browser, so a move asked while one of the owner's own traversals is
// on its way (a stack's close) is made once that traversal committed (a push made before would be undone by its
// landing, a replace would rewrite the entry being left), in the order asked, but a replace ahead of the waiting
// pushes: it is about the entry the page goes to. The browser's Navigation API (required: Chrome 102, Safari 26.2,
// Firefox 147; the page's entry checks for it) tells of every move before it commits, the person's Back and Forward
// among them: one of theirs drops the moves waiting. A traversal goes to an entry by its key (`navigation.traverseTo`).
// A navigation first lets the sheets leave their entry (`onNavigate`): with a stack open it replaces the stack's entry.
// No two entries in a row show one address, so every Back moves the page: a navigation to where the page is makes no
// entry but renews the current one in place (a new key: a new screen, as a link to the page shown reloads it in a
// browser; a stack open there closes instead), and a replace that gives the entry the address of the one below it is
// followed by a traversal back to that entry (a view closed, a page gone up from a place deleted under it). A stack's
// push tells its asker how it went, in the operation that made it, never inferred from a later event: made, or not made
// (dropped by the person's traversal while it waited, or refused). Only the owner touches navigation: page code never
// cancels or intercepts one (target §21), so every traversal the owner starts commits unless the person's own Back or
// Forward overtakes it; a write the browser refuses (past its rate limit, past its state's size) is reported, nothing
// more. A callback never runs while its operation is mid-update: `pushState` and `replaceState` fire the Navigation
// API's events synchronously, so the sheets' landing runs inside the owner's write; a write's result, a sheet's `ended`
// and each of its subscribers' notices are collected (`later`) and called once the outermost operation (`operation`:
// each of the owner's and the sheets' entry points, and the events they follow) has written all its state and asked all
// its moves, also when it threw, so a callback starts from a coherent state and what it asks comes after them. Each is
// called on its own: a throw is reported, the next is still called. Browser only; the owner takes the window it works
// on, so its tests give it a recorded one.

import { BACKGROUND_CONTEXT, reportError } from "../index.ts";

/** What the owner uses of the page's Navigation API. */
export type HistoryNavigation = {
	readonly currentEntry: { readonly key: string; readonly index: number; readonly url: string | null } | null;
	entries(): readonly { readonly key: string; readonly url: string | null }[];
	/**
	 * How the document was loaded: the entry it was loaded from (`null` from another site; a reload's is the entry
	 * itself). Absent before Chrome 123, where a page loaded on a stack's entry goes to its base as after a reload.
	 */
	readonly activation?: { readonly from: { readonly index: number } | null } | null;
	traverseTo(
		key: string,
		options: { readonly info: unknown },
	): { readonly committed?: Promise<unknown>; readonly finished?: Promise<unknown> };
	addEventListener(type: "navigate", listener: (event: NavigationEvent) => void): void;
	addEventListener(type: "currententrychange", listener: (event: EntryChange) => void): void;
};

/** What the owner reads of a `navigate` event. */
export type NavigationEvent = { readonly navigationType: string; readonly info: unknown };

/**
 * What the sheets read of a `currententrychange` event: how the page got there (`null`: a state update in place) and
 * the entry it left.
 */
export type EntryChange = { readonly navigationType: string | null; readonly from: { readonly index: number } };

/**
 * What the owner and the sheets use of the page's window: its history, its navigation, and its `popstate` (a traversal
 * WebKit tells a cross-origin frame by `popstate` alone, no `currententrychange`).
 */
export type HistoryWindow = {
	readonly history: Pick<History, "state" | "pushState" | "replaceState">;
	readonly navigation: HistoryNavigation;
	addEventListener(type: "popstate", listener: () => void): void;
};

/** An entry's state as a move writes it, from the current entry's state (any page code's: a trust boundary). */
export type EntryState = (current: unknown) => object;

/** A replace's state from the current entry's, or `undefined` when that entry needs no write. */
export type ReplaceState = (current: unknown) => object | undefined;

/** What a stack's push tells its asker: made, or not made (dropped while it waited, or refused). */
export type Told = { readonly made: () => void; readonly notMade: () => void };

/**
 * How a navigation makes its entry: a new one (`push`), in place of the entry of the stack of sheets it leaves
 * (`replace`), in place of the current entry where it goes where the page is (`renew`: its state, a new key, no new
 * entry), or none (`stay`: it goes where the page is with a stack open there, which closes, back to the entry under
 * it).
 */
export type NavigationStep = "push" | "replace" | "renew" | "stay";

/** A move of the history; a stack's push carries what its asker is told. */
type Move =
	| { readonly kind: "push"; readonly url: string | undefined; readonly state: EntryState; readonly told?: Told }
	| { readonly kind: "replace"; readonly url: string | undefined; readonly state: ReplaceState }
	| { readonly kind: "traverse"; readonly key: string };

/** The `info` the owner's own traversals carry: a `navigate` event without it is someone else's (the person's). */
const OWN = Symbol("pi.history");

/**
 * The page's one owner of its history moves (see the file's head): each made when asked, but while one of its own
 * traversals is on its way, then once it committed, in the order asked (a replace after the traversal and the replaces
 * asked before it, ahead of the waiting pushes). The person's traversal drops the moves waiting.
 */
export class PageHistory {
	readonly #window: HistoryWindow;
	/** The moves asked while a traversal of the owner's is on its way. */
	#waiting: Move[] = [];
	#traversing = false;
	#leave: ((here: boolean) => NavigationStep) | undefined;
	/** How deep in operations the owner is, and the callbacks they produced (see the file's head). */
	#depth = 0;
	readonly #later: (() => void)[] = [];

	constructor(window: HistoryWindow) {
		this.#window = window;
		window.navigation.addEventListener("navigate", (event) =>
			this.operation(() => {
				// The person moved: what waited was asked of the page they left.
				if (event.navigationType === "traverse" && event.info !== OWN) this.#dropWaiting();
			}),
		);
	}

	/**
	 * Runs `operation` as one of the owner's: the callbacks it and the operations inside it produce (`later`) run once
	 * the outermost one has ended, its state written and its moves asked.
	 */
	operation<T>(operation: () => T): T {
		this.#depth += 1;
		try {
			return operation();
		} finally {
			// Also when the operation threw (a state builder's bug): its error goes on, the owner goes on.
			this.#depth -= 1;
			if (this.#depth === 0) for (const callback of this.#later.splice(0)) deliver(callback);
		}
	}

	/** Calls `callback` once the current operation has ended; outside one, at once. */
	later(callback: () => void): void {
		if (this.#depth > 0) this.#later.push(callback);
		else deliver(callback);
	}

	/**
	 * A navigation to `url`: the sheets leave their entry first (`onNavigate`), answering whether the new entry
	 * replaces the stack's entry or is pushed (after a stack's close on its way). A navigation to where the page is
	 * (the same path and query: a link to the screen shown, a row of the place one is on) makes no entry, so no Back
	 * step repeats the screen: it renews the current entry in place (a new screen), or closes a stack of sheets open
	 * there. While one of the owner's traversals is on its way the page is not yet where it goes: the navigation waits,
	 * and once the traversal landed it renews the entry it landed on if it goes there (`#run`), else it is a step.
	 */
	push(url: string, state: EntryState): void {
		this.operation(() => {
			const here = !this.#traversing && this.#isHere(url);
			const step = this.#leave?.(here) ?? (here ? "renew" : "push");
			if (step === "stay") return;
			this.#ask({ kind: step === "renew" ? "replace" : step, url, state });
		});
	}

	/** Whether `url` is the current entry's address: its path and query. */
	#isHere(url: string): boolean {
		const current = this.#window.navigation.currentEntry?.url;
		if (current === null || current === undefined) return false;
		const here = new URL(current, "http://page");
		return sameAddress(new URL(url, here), here);
	}

	/**
	 * The entry of a stack of sheets over the current one (the same address); `told` learns whether it was made. Answers
	 * a cancel, which takes it out while it waits.
	 */
	pushStack(state: EntryState, told: Told): () => void {
		const move: Move = { kind: "push", url: undefined, state, told };
		this.operation(() => this.#ask(move));
		return () => {
			const at = this.#waiting.indexOf(move);
			if (at !== -1) this.#waiting.splice(at, 1);
		};
	}

	/**
	 * The current entry's address and state in place (while a traversal is on its way: on the entry it lands on); a
	 * state of `undefined` from `state`, read when the move is made, writes nothing.
	 */
	replace(url: string | undefined, state: ReplaceState): void {
		this.operation(() => this.#ask({ kind: "replace", url, state }));
	}

	/** A traversal to the entry `key` (a stack's close: the entry below it). */
	traverse(key: string): void {
		this.operation(() => this.#ask({ kind: "traverse", key }));
	}

	/**
	 * Registers how a navigation leaves the sheets (the coordinator, which lives as long as the window), told whether it
	 * goes where the page is (`here`): it answers whether the navigation replaces the stack's entry, is pushed, renews
	 * the current entry, or makes none.
	 */
	onNavigate(leave: (here: boolean) => NavigationStep): void {
		this.#leave = leave;
	}

	/** Makes `move` now, or once the traversal on its way committed (a replace ahead of the waiting pushes). */
	#ask(move: Move): void {
		if (!this.#traversing) {
			this.#make(move);
			return;
		}
		if (move.kind !== "replace") {
			this.#waiting.push(move);
			return;
		}
		// After the last traversal waiting and the replaces asked after it: in the order asked, on the entry it lands on.
		let at = this.#waiting.findLastIndex((waiting) => waiting.kind === "traverse") + 1;
		while (this.#waiting[at]?.kind === "replace") at += 1;
		this.#waiting.splice(at, 0, move);
	}

	/** Makes `move` on the window's history, and tells its asker how it went. */
	#make(move: Move): void {
		const { history, navigation } = this.#window;
		switch (move.kind) {
			case "push":
			case "replace": {
				// A replace that repeats the entry below it is made, then the page goes back to that entry: no two entries in
				// a row show one screen, so one Back always moves (a view closed, a page gone up to where it was). Made first,
				// so the page is at the new address at once, as with any replace, while the traversal is on its way.
				const below = move.kind === "replace" ? this.#below(move.url) : undefined;
				const state = move.state(history.state);
				if (state === undefined) return;
				try {
					if (move.kind === "push") history.pushState(state, "", move.url);
					else history.replaceState(state, "", move.url);
				} catch (error) {
					// Refused (WebKit past 100 history calls in 10 s, Firefox past its state's size): reported, its asker
					// told it was not made, nothing more; the moves after it are still made.
					if (move.kind === "push" && move.told !== undefined) this.later(move.told.notMade);
					reportError("p4 web: the browser refused a history write", error, BACKGROUND_CONTEXT);
					return;
				}
				if (move.kind === "push" && move.told !== undefined) this.later(move.told.made);
				if (below !== undefined) this.#make({ kind: "traverse", key: below });
				return;
			}
			case "traverse": {
				if (navigation.currentEntry?.key === move.key) return;
				this.#traversing = true;
				// The API always answers both promises; the DOM types mark a WebIDL dictionary's members optional.
				const { committed, finished } = navigation.traverseTo(move.key, { info: OWN });
				// Committed, or aborted by the person's own traversal (which dropped what waited): either way the waiting
				// moves' turn. `finished` settles as `committed` does; nothing waits on it.
				const over = () =>
					this.operation(() => {
						this.#traversing = false;
						this.#run();
					});
				committed!.then(over, over);
				finished!.catch(() => undefined);
				return;
			}
		}
	}

	/**
	 * The key of the entry below the current one where a replace to `url` would give the current entry that entry's
	 * address (and a new one: a replace keeping the address, as on a stack of sheets' entry, which shares its base's
	 * address, is never one); else `undefined`.
	 */
	#below(url: string | undefined): string | undefined {
		const { navigation } = this.#window;
		const current = navigation.currentEntry;
		if (url === undefined || current === null || current.url === null) return undefined;
		const below = navigation.entries()[current.index - 1];
		if (below === undefined || below.url === null) return undefined;
		const here = new URL(current.url, "http://page");
		const to = new URL(url, here);
		const back = new URL(below.url, here);
		return !sameAddress(to, here) && sameAddress(to, back) ? below.key : undefined;
	}

	/**
	 * Makes the waiting moves, in order, until one is a traversal again. A navigation asked while the traversal was on
	 * its way could not tell where the page would be: one that goes where it landed renews that entry in place, as at
	 * rest (no Back step repeating the screen), unless a stack's push was made on it in this run (the stack's entry
	 * shares its base's address; the sheets decided that navigation's step when it was asked).
	 */
	#run(): void {
		let stacked = false;
		while (!this.#traversing && this.#waiting.length > 0) {
			const move = this.#waiting.shift()!;
			if (move.kind === "push" && move.told !== undefined) stacked = true;
			const renews = move.kind === "push" && move.url !== undefined && !stacked && this.#isHere(move.url);
			this.#make(renews ? { kind: "replace", url: move.url, state: move.state } : move);
		}
	}

	/** The person moved the history: the waiting moves are dropped, their askers told they were not made. */
	#dropWaiting(): void {
		for (const move of this.#waiting.splice(0))
			if (move.kind === "push" && move.told !== undefined) this.later(move.told.notMade);
	}
}

/** Each window's owner, gone with its window. */
const owners = new WeakMap<HistoryWindow, PageHistory>();

/** `window`'s history owner, made at its first use. */
export function historyOf(window: HistoryWindow): PageHistory {
	let owner = owners.get(window);
	if (owner === undefined) {
		owner = new PageHistory(window);
		owners.set(window, owner);
	}
	return owner;
}

/** Whether `a` and `b` are one address of the page: the same origin, path and query (a fragment aside). */
function sameAddress(a: URL, b: URL): boolean {
	return a.origin === b.origin && a.pathname === b.pathname && a.search === b.search;
}

/** Calls `callback` on its own: a throw is reported, and the callbacks after it are still called. */
function deliver(callback: () => void): void {
	try {
		callback();
	} catch (error) {
		reportError("p4 web: a history callback failed", error, BACKGROUND_CONTEXT);
	}
}
