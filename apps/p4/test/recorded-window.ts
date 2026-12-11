// A browser's window as the page's history owner sees it (`src/api/v1/web/page-history.ts`), recorded for the tests of
// the owner and the sheets: entries with a URL, a state and a key; `pushState` and `replaceState` as the History API
// makes them (a `navigate` event, then `currententrychange`, both at once); `navigation.traverseTo` in a later task, as
// a browser traverses, aborted by the person's own traversal (`back`, `forward`, `traverse`); other page code's
// `navigation.updateCurrentEntry` (`updateNavigationState`: `currententrychange` alone, of no navigation type); the
// navigation that loaded the document (`navigation.activation`), as the test gives it.

import type { EntryChange, HistoryNavigation, HistoryWindow, NavigationEvent } from "../src/api/v1/web/page-history.ts";

/** One history entry. */
export type Entry = { url: string; state: unknown; readonly key: string };

/** A traversal of the owner's on its way: its target and how it ends. */
type Traversal = { readonly timer: ReturnType<typeof setTimeout>; readonly abort: () => void };

/** The recorded window (see the file's head). */
export class RecordedWindow implements HistoryWindow {
	readonly entries: Entry[];
	index: number;
	/** Every call the owner made, in order: `pushState`, `replaceState`, `traverseTo <key>`. */
	readonly calls: string[] = [];
	#keys = 0;
	#traversal: Traversal | undefined;
	readonly #navigate: ((event: NavigationEvent) => void)[] = [];
	readonly #changed: ((event: EntryChange) => void)[] = [];

	readonly history = {
		state: null as unknown,
		pushState: (state: unknown, _unused: string, url?: string | null) => {
			this.calls.push("pushState");
			this.#fire({ navigationType: "push", info: undefined });
			const from = this.index;
			this.entries.splice(this.index + 1);
			this.entries.push({ url: url ?? this.url, state, key: this.#key() });
			this.index += 1;
			this.#land("push", from);
		},
		replaceState: (state: unknown, _unused: string, url?: string | null) => {
			this.calls.push("replaceState");
			this.#fire({ navigationType: "replace", info: undefined });
			const entry = this.entries[this.index]!;
			entry.state = state;
			entry.url = url ?? entry.url;
			this.#land("replace", this.index);
		},
	};

	readonly navigation = {
		currentEntry: null as { readonly key: string; readonly index: number; readonly url: string } | null,
		entries: () => this.entries.map(({ key, url }) => ({ key, url })),
		activation: null as HistoryNavigation["activation"],
		traverseTo: (key: string, { info }: { readonly info: unknown }) => {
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
				const from = this.index;
				this.index = to;
				this.#land("traverse", from);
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
	} satisfies HistoryNavigation;

	/** A document loaded on `entries[index]`, by the navigation `activation` names (by default none: a fresh load). */
	constructor(
		entries: readonly { readonly url: string; readonly state?: unknown }[],
		index = entries.length - 1,
		activation: HistoryNavigation["activation"] = null,
	) {
		this.entries = entries.map(({ url, state }) => ({ url, state: state ?? null, key: this.#key() }));
		this.index = index;
		this.navigation.activation = activation;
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

	/** The person's Back, Forward, or a step `delta` away: it aborts a traversal of the owner's on its way. */
	traverse(delta: number): void {
		const own = this.#traversal;
		if (own !== undefined) {
			clearTimeout(own.timer);
			this.#traversal = undefined;
			own.abort();
		}
		this.#fire({ navigationType: "traverse", info: undefined });
		const from = this.index;
		this.index = Math.max(0, Math.min(this.entries.length - 1, this.index + delta));
		this.#land("traverse", from);
	}

	/** Whether the current entry is a stack of sheets' entry (its state has the marker). */
	onStack(): boolean {
		const state = this.history.state as { p4sheet?: unknown } | null;
		return state?.p4sheet !== undefined;
	}

	/**
	 * Other page code's `navigation.updateCurrentEntry`: the Navigation API's own state of the entry changes (not
	 * `history.state`), with a `currententrychange` of no navigation type and no `navigate` event.
	 */
	updateNavigationState(): void {
		this.#land(null, this.index);
	}

	#key(): string {
		this.#keys += 1;
		return `e${this.#keys - 1}`;
	}

	#fire(event: NavigationEvent): void {
		for (const listener of this.#navigate) listener(event);
	}

	#land(navigationType: EntryChange["navigationType"], from: number): void {
		this.#sync();
		for (const listener of this.#changed) listener({ navigationType, from: { index: from } });
	}

	#sync(): void {
		const entry = this.entries[this.index]!;
		this.history.state = entry.state;
		this.navigation.currentEntry = { key: entry.key, index: this.index, url: entry.url };
	}
}

/** The next task: what was queued before it (a traversal's, and its commit's reactions) has run. */
export function turn(): Promise<void> {
	return new Promise((done) => setTimeout(done, 0));
}
