// The page's history, one owner per page (`PageHistory`, target §21 "Back, reload, links"): every move goes through it.
// A traversal is asynchronous in every browser, so a move asked while the owner's own traversal is on its way waits for
// it to commit (a push made before would be undone by its landing, a replace would rewrite the entry being left), in
// order, but a replace ahead of waiting pushes: it is about the entry the page goes to. The person's Back or Forward
// (told by the Navigation API before it commits) drops the moves waiting. The Navigation API is required (Chrome 102,
// Safari 26.2, Firefox 147; the page's entry checks for it).
//
// No two entries in a row show one address, so every Back moves the page: a navigation to where the page is renews the
// current entry in place (a new key), and a replace giving the entry the address of the one below traverses back to it.
// A way back (`backTo`, the modal route's close) leaves the sheets first, then traverses to the entry below where it is
// at the address asked, so Forward comes back; else it replaces. A replace and a way back are decided from the entry
// the move is made on (`Replacement`), so one asked while a traversal is on its way reads the entry it lands on. The
// owner traverses only to an entry of this document (`sameDocument`): a traversal never loads the page anew, so after a
// reload, whose entries below are another document's, both replace in place. The accepted limit: two entries in a row
// may then show one address (the one from before the reload, the one replaced), one Back moving to the same page. A
// stack's push tells its asker how it went in the operation that made it, never inferred from a later event. Page code
// never cancels or intercepts a navigation, so the owner's traversals commit unless the person overtakes them (one the
// browser leaves unanswered holds the moves after it for `TRAVERSAL_WAIT` at most); a write the browser refuses (rate
// limit, state size) is reported, nothing more.
//
// `pushState` and `replaceState` fire the Navigation API's events synchronously, so callbacks are collected and called
// once the outermost operation has written all its state, also when it threw: a callback starts from a coherent state.
// Each is called on its own (a throw is reported). The owner takes the window it works on, so tests give it a recorded
// one. Browser only.

import { BACKGROUND_CONTEXT, reportError } from "../index.ts";

/** What the owner uses of the page's Navigation API. */
export type HistoryNavigation = {
	readonly currentEntry: { readonly key: string; readonly index: number; readonly url: string | null } | null;
	entries(): readonly { readonly key: string; readonly url: string | null; readonly sameDocument: boolean }[];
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

/**
 * Where a replace or a way back goes and what it writes, decided when the move is made from the current entry's address
 * (its path and query) and state (any page code's: a trust boundary); `undefined` when that entry needs no write.
 */
export type Replacement = (
	here: string,
	current: unknown,
) => { readonly url: string; readonly state: object } | undefined;

/** What a stack's push tells its asker: made, or not made (dropped while it waited, or refused). */
export type Told = { readonly made: () => void; readonly notMade: () => void };

/**
 * How a navigation makes its entry: a new one (`push`), in place of the entry of the stack of sheets it leaves
 * (`replace`), in place of the current entry where it goes where the page is (`renew`: its state, a new key, no new
 * entry), or none (`stay`: it goes where the page is with a stack open there, which closes, back to the entry under
 * it).
 */
export type NavigationStep = "push" | "replace" | "renew" | "stay";

/**
 * A move of the history; a stack's push carries what its asker is told; a way back goes to the entry below where it
 * is at its address, else replaces.
 */
type Move =
	| { readonly kind: "push"; readonly url: string | undefined; readonly state: EntryState; readonly told?: Told }
	| { readonly kind: "replace"; readonly to: Replacement }
	| { readonly kind: "back"; readonly to: Replacement }
	| { readonly kind: "traverse"; readonly key: string };

/** The `info` the owner's own traversals carry: a `navigate` event without it is someone else's (the person's). */
const OWN = Symbol("pi.history");

/**
 * How long (ms) the owner waits for its traversal to commit before making the moves held behind it anyway. A traversal
 * in the page's document commits within a frame or two.
 */
export const TRAVERSAL_WAIT = 1000;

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
	 * there. `renewAfterSheets` also renews the entry under a closing stack, after its traversal. While one of the
	 * owner's traversals is on its way the page is not yet where it goes: the navigation waits,
	 * and once the traversal landed it renews the entry it landed on if it goes there (`#run`), else it is a step.
	 */
	push(url: string, state: EntryState, renewAfterSheets = false): void {
		this.operation(() => {
			const here = !this.#traversing && this.#isHere(url);
			const step = this.#leave?.(here) ?? (here ? "renew" : "push");
			if (step === "stay" && !renewAfterSheets) return;
			this.#ask(step === "push" ? { kind: "push", url, state } : { kind: "replace", to: renewal(url, state) });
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
	 * The current entry's address and state in place, as `to` decides them when the move is made (while a traversal is on
	 * its way: on the entry it lands on); `undefined` from it writes nothing.
	 */
	replace(to: Replacement): void {
		this.operation(() => this.#ask({ kind: "replace", to }));
	}

	/**
	 * Goes where `to` decides from the current entry, as Back would: the sheets leave first (an open stack closes, back
	 * to the entry under it, as for a navigation to where the page is), then a traversal to the entry below where that
	 * entry is at `to`'s address and of this document (so Forward comes back), else that address in place (`replace`).
	 * Decided when the move is made (while a traversal is on its way: on the entry it lands on). Never off the site, and
	 * never a load: the page sees only its own entries and traverses only to its own document's.
	 */
	backTo(to: Replacement): void {
		this.operation(() => {
			this.#leave?.(true);
			this.#ask({ kind: "back", to });
		});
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
		// Anything but a replace waits in the order asked: a way back may traverse, so it is a step of its own.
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
			case "back": {
				const to = move.to(this.#here(), history.state);
				if (to === undefined) return;
				const below = this.#entryBelow();
				if (below !== undefined && sameAddress(new URL(to.url, below.url), below.url))
					this.#make({ kind: "traverse", key: below.key });
				else this.#replace(to.url, to.state);
				return;
			}
			case "replace": {
				const to = move.to(this.#here(), history.state);
				if (to !== undefined) this.#replace(to.url, to.state);
				return;
			}
			case "push": {
				const state = move.state(history.state);
				try {
					history.pushState(state, "", move.url);
				} catch (error) {
					if (move.told !== undefined) this.later(move.told.notMade);
					refused(error);
					return;
				}
				if (move.told !== undefined) this.later(move.told.made);
				return;
			}
			case "traverse": {
				if (navigation.currentEntry?.key === move.key) return;
				// An entry the page no longer has (a key the browser gave anew): nothing to go to, nothing to wait for.
				if (!navigation.entries().some(({ key }) => key === move.key)) return;
				this.#traversing = true;
				// Committed, or aborted by the person's own traversal (which dropped what waited): either way the waiting
				// moves' turn. Or not answered in time: iOS Safari's can leave a traversal's promises unsettled, which
				// would hold every later push (each sheet's open, each route) for the page's life.
				let ended = false;
				const over = () => {
					if (ended) return;
					ended = true;
					clearTimeout(timer);
					this.operation(() => {
						this.#traversing = false;
						this.#run();
					});
				};
				const timer = setTimeout(over, TRAVERSAL_WAIT);
				try {
					// The API always answers both promises; the DOM types mark a WebIDL dictionary's members optional.
					const { committed, finished } = navigation.traverseTo(move.key, { info: OWN });
					committed!.then(over, over);
					// `finished` settles as `committed` does; nothing waits on it.
					finished!.catch(() => undefined);
				} catch (error) {
					refused(error);
					over();
				}
				return;
			}
		}
	}

	/**
	 * Writes `url` and `state` in place of the current entry. A replace that repeats the entry below it is made, then the
	 * page goes back to that entry: no two entries in a row show one screen, so one Back always moves (a view closed, a
	 * page gone up to where it was). Made first, so the page is at the new address at once, as with any replace, while
	 * the traversal is on its way.
	 */
	#replace(url: string, state: object): void {
		const below = this.#below(url);
		try {
			this.#window.history.replaceState(state, "", url);
		} catch (error) {
			refused(error);
			return;
		}
		if (below !== undefined) this.#make({ kind: "traverse", key: below });
	}

	/**
	 * The key of the entry below the current one where a replace to `url` would give the current entry that entry's
	 * address (and a new one: a replace keeping the address, as on a stack of sheets' entry, which shares its base's
	 * address, is never one); else `undefined`.
	 */
	#below(url: string): string | undefined {
		const below = this.#entryBelow();
		if (below === undefined) return undefined;
		const to = new URL(url, below.url);
		return !sameAddress(to, new URL(this.#here(), below.url)) && sameAddress(to, below.url) ? below.key : undefined;
	}

	/**
	 * The entry below the current one, where the owner may traverse to it: its key and its address (none: the first the
	 * page sees, one of no address, or one of another document, which a traversal would load anew: a reload's).
	 */
	#entryBelow(): { readonly key: string; readonly url: URL } | undefined {
		const { navigation } = this.#window;
		const current = navigation.currentEntry;
		if (current === null || current.url === null) return undefined;
		const below = navigation.entries()[current.index - 1];
		if (below === undefined || below.url === null || !below.sameDocument) return undefined;
		return { key: below.key, url: new URL(below.url, new URL(current.url, "http://page")) };
	}

	/** The current entry's address: its path and query (none before the page has an entry: `""`). */
	#here(): string {
		const url = this.#window.navigation.currentEntry?.url;
		if (url === null || url === undefined) return "";
		const here = new URL(url, "http://page");
		return here.pathname + here.search;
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
			if (move.kind === "push" && move.url !== undefined && !stacked && this.#isHere(move.url))
				this.#make({ kind: "replace", to: renewal(move.url, move.state) });
			else this.#make(move);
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

/** A navigation made in place of the current entry: `url`, its state made by `state` from the entry's. */
function renewal(url: string, state: EntryState): Replacement {
	return (_here, current) => ({ url, state: state(current) });
}

/**
 * A write the browser refused (WebKit past 100 history calls in 10 s, Firefox past its state's size): reported, nothing
 * more; the moves after it are still made.
 */
function refused(error: unknown): void {
	reportError("pi-roam web: the browser refused a history write", error, BACKGROUND_CONTEXT);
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
		reportError("pi-roam web: a history callback failed", error, BACKGROUND_CONTEXT);
	}
}
