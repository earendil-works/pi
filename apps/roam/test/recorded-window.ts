// A browser's window as the page's history owner sees it, recorded for the owner's and the sheets' tests. It moves as a browser's does: `navigation.traverseTo` lands in a later task and the person's own
// traversal aborts it; a traversal's `popstate` may come alone (`traverse(delta, "popstate")`: WebKit's Back in a
// cross-origin frame withholds the entry change). An entry given as another document's (`sameDocument: false`) is one
// from before a reload. Ended, a traversal on its way never lands
// and nothing moves the history any more.

import type { EntryChange, HistoryNavigation, HistoryWindow, NavigationEvent } from "../src/api/v1/web/page-history.ts";

/** The origin of its addresses. */
const ORIGIN = "http://pi.test";

/**
 * One history entry: its address, its state, its slot's key, its own id (a new one at each replace), and whether it is
 * the page's document's (one from before a reload is not).
 */
export type Entry = { url: string; state: unknown; readonly key: string; id: string; readonly sameDocument: boolean };

/**
 * An entry as the Navigation API names it: its key, its id, its index, its address in full (the origin's) and whether
 * it is the page's document's.
 */
type NavigationEntry = {
	readonly key: string;
	readonly id: string;
	readonly index: number;
	readonly url: string;
	readonly sameDocument: boolean;
};

/** The recorded navigation: the owner's part, and taking a listener back (`useRoute`'s and the popups' own). */
type RecordedNavigation = HistoryNavigation & {
	removeEventListener(type: "navigate" | "currententrychange", listener: (event: never) => void): void;
};

/** A move the page made: an entry pushed, the current one replaced, or a traversal to an entry, with its address. */
export type Move = { readonly kind: "push" | "replace" | "traverse"; readonly to: string };

/** A traversal of the owner's on its way: its target and how it ends. */
type Traversal = { readonly timer: ReturnType<typeof setTimeout>; readonly abort: () => void };

/** The recorded window (see the file's head). */
export class RecordedWindow implements HistoryWindow {
	/** Its own top: no frame. */
	readonly top: unknown = this;
	/** Its display mode: a tab's, until a test says an app's (`standalone`, `fullscreen`). */
	displayMode = "browser";
	readonly entries: Entry[];
	index: number;
	/** Every call the owner made, in order: `pushState`, `replaceState`, `traverseTo <key>`. */
	readonly calls: string[] = [];
	/** Every move the page made, in order, with the address it went to (a traversal: once it landed). */
	readonly moves: Move[] = [];
	readonly #landed: (url: string) => void;
	#keys = 0;
	#ids = 0;
	#traversal: Traversal | undefined;
	#ended = false;
	readonly #navigate: ((event: NavigationEvent) => void)[] = [];
	readonly #changed: ((event: EntryChange) => void)[] = [];
	readonly #popped: (() => void)[] = [];

	readonly history = {
		state: null as unknown,
		pushState: (state: unknown, _unused: string, url?: string | null) => {
			if (this.#ended) return;
			this.calls.push("pushState");
			this.#fire({ navigationType: "push", info: undefined });
			const left = this.#current();
			this.entries.splice(this.index + 1);
			this.entries.push({ url: url ?? this.url, state, key: this.#key(), id: this.#id(), sameDocument: true });
			this.moves.push({ kind: "push", to: url ?? this.url });
			this.index += 1;
			this.#land("push", left);
		},
		replaceState: (state: unknown, _unused: string, url?: string | null) => {
			if (this.#ended) return;
			this.calls.push("replaceState");
			this.#fire({ navigationType: "replace", info: undefined });
			// The entry replaced leaves the list, as a browser's does: its index is -1 from now on.
			const left = { ...this.#current(), index: -1 };
			const entry = this.entries[this.index]!;
			entry.state = state;
			entry.url = url ?? entry.url;
			// A replace makes a new entry in the same slot: its key kept, an id of its own.
			entry.id = this.#id();
			this.moves.push({ kind: "replace", to: entry.url });
			this.#land("replace", left);
		},
	};

	readonly navigation = {
		currentEntry: null as NavigationEntry | null,
		entries: () => this.entries.map((entry, index) => this.#named(entry, index)),
		activation: null as HistoryNavigation["activation"],
		traverseTo: (key: string, { info }: { readonly info: unknown }) => {
			if (this.#ended) {
				const aborted = Promise.reject(new Error("AbortError"));
				return { committed: aborted, finished: aborted };
			}
			this.calls.push(`traverseTo ${key}`);
			let settle: { resolve: () => void; reject: (error: Error) => void } | undefined;
			const committed = new Promise<void>((resolve, reject) => {
				settle = { resolve, reject };
			});
			const timer = setTimeout(() => {
				this.#traversal = undefined;
				const to = this.entries.findIndex((entry) => entry.key === key);
				if (to === -1) {
					settle!.reject(new Error("InvalidStateError"));
					return;
				}
				this.#fire({ navigationType: "traverse", info });
				const left = this.#current();
				this.index = to;
				this.moves.push({ kind: "traverse", to: this.url });
				this.#land("traverse", left);
				settle!.resolve();
			}, 0);
			this.#traversal = { timer, abort: () => settle!.reject(new Error("AbortError")) };
			return { committed, finished: committed };
		},
		// One listener type per event name (the declaration's overloads), told apart by `type`.
		addEventListener: (type: string, listener: (event: never) => void) => {
			if (type === "navigate") this.#navigate.push(listener as (event: NavigationEvent) => void);
			else this.#changed.push(listener as (event: EntryChange) => void);
		},
		removeEventListener: (type: string, listener: (event: never) => void) => {
			const listeners: ((event: never) => void)[] = type === "navigate" ? this.#navigate : this.#changed;
			const at = listeners.indexOf(listener);
			if (at !== -1) listeners.splice(at, 1);
		},
	} satisfies RecordedNavigation;

	/** Its browser: no Chromium on Android, until a test says so. */
	navigator = { userAgent: "Node", platform: "Linux x86_64" };

	matchMedia(query: string): { readonly matches: boolean } {
		return { matches: query === `(display-mode: ${this.displayMode})` };
	}

	/**
	 * A document loaded on `entries[index]`, by the navigation `activation` names (by default none: a fresh load), each
	 * entry the page's document's unless given as another's; `landed` is told each entry the page lands on (none told
	 * for the first).
	 */
	constructor(
		entries: readonly { readonly url: string; readonly state?: unknown; readonly sameDocument?: boolean }[],
		index = entries.length - 1,
		activation: HistoryNavigation["activation"] = null,
		landed: (url: string) => void = () => {},
	) {
		this.entries = entries.map(({ url, state, sameDocument = true }) => ({
			url,
			state: state ?? null,
			key: this.#key(),
			id: this.#id(),
			sameDocument,
		}));
		this.index = index;
		this.navigation.activation = activation;
		this.#landed = landed;
		this.#sync();
	}

	/** The current entry's URL. */
	get url(): string {
		return this.entries[this.index]!.url;
	}

	/** The entries' URLs, in order. */
	urls(): readonly string[] {
		return this.entries.map(({ url }) => url);
	}

	/**
	 * The person's Back, Forward, or a step `delta` away: it aborts a traversal of the owner's on its way. Told by the
	 * entry change and `popstate`, or (`told: "popstate"`) by `popstate` alone, as WebKit tells a cross-origin frame.
	 */
	traverse(delta: number, told: "both" | "popstate" = "both"): void {
		if (this.#ended) return;
		this.#abortTraversal();
		this.#fire({ navigationType: "traverse", info: undefined });
		const left = this.#current();
		this.index = Math.max(0, Math.min(this.entries.length - 1, this.index + delta));
		if (told === "both") {
			this.#land("traverse", left);
			return;
		}
		this.#arrive();
		this.#popstate();
	}

	/**
	 * The window's `popstate` listeners (the sheets' coordinator's).
	 */
	addEventListener(_type: "popstate", listener: () => void): void {
		this.#popped.push(listener);
	}

	/** Ends the history: a traversal of the owner's on its way never lands, and nothing moves it any more. */
	end(): void {
		this.#ended = true;
		this.#abortTraversal();
	}

	/** Aborts the owner's traversal on its way, if any: it never lands, its promises rejected. */
	#abortTraversal(): void {
		const own = this.#traversal;
		if (own === undefined) return;
		clearTimeout(own.timer);
		this.#traversal = undefined;
		own.abort();
	}

	/** Whether the current entry is a stack of sheets' entry (its state has the marker). */
	onStack(): boolean {
		const state = this.history.state as { roamSheet?: unknown } | null;
		return state?.roamSheet !== undefined;
	}

	/**
	 * Other page code's `navigation.updateCurrentEntry`: the Navigation API's own state of the entry changes (not
	 * `history.state`), with a `currententrychange` of no navigation type and no `navigate` event.
	 */
	updateNavigationState(): void {
		this.#land(null, this.#current());
	}

	#key(): string {
		this.#keys += 1;
		return `e${this.#keys - 1}`;
	}

	#fire(event: NavigationEvent): void {
		for (const listener of this.#navigate) listener(event);
	}

	#id(): string {
		this.#ids += 1;
		return `id${this.#ids - 1}`;
	}

	/** The current entry as the Navigation API names it, as it is now. */
	#current(): NavigationEntry {
		return this.#named(this.entries[this.index]!, this.index);
	}

	/** `entry`, at `index`, as the Navigation API names it: its address in full. */
	#named({ key, id, url, sameDocument }: Entry, index: number): NavigationEntry {
		return { key, id, index, url: new URL(url, ORIGIN).href, sameDocument };
	}

	/**
	 * The page lands on the current entry, having left `left`: its `currententrychange` (whose `from` it is), then a
	 * traversal's `popstate`, back to back as a browser fires them.
	 */
	#land(navigationType: EntryChange["navigationType"], left: NavigationEntry): void {
		this.#arrive();
		const change = { navigationType, from: left };
		for (const listener of this.#changed) listener(change);
		if (navigationType === "traverse") this.#popstate();
	}

	/** The page is at the current entry: its state read, its address told to `landed`. */
	#arrive(): void {
		this.#sync();
		this.#landed(this.url);
	}

	/** A traversal's `popstate`, told to the window's listeners. */
	#popstate(): void {
		for (const listener of this.#popped) listener();
	}

	#sync(): void {
		const entry = this.entries[this.index]!;
		this.history.state = entry.state;
		this.navigation.currentEntry = this.#current();
	}
}

/** The next task: what was queued before it (a traversal's, and its commit's reactions) has run. */
export function turn(): Promise<void> {
	return new Promise((done) => setTimeout(done, 0));
}
