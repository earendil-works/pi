// A browser's window as the page's history owner sees it (`src/api/v1/page-history.ts`), recorded for the tests of the
// owner and the sheets: entries with a URL, a state and a key; `pushState` and `replaceState` as the History API makes
// them (a `navigate` event, then `currententrychange`, both at once); `navigation.traverseTo` in a later task, as a
// browser traverses, aborted by the person's own traversal (`back`, `forward`, `traverse`); animation frames run by
// `paint`, one frame at a time.

import type { HistoryNavigation, HistoryWindow, NavigationEvent } from "../src/api/v1/page-history.ts";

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
	readonly #changed: (() => void)[] = [];
	#frames: (() => void)[] = [];

	readonly history = {
		state: null as unknown,
		pushState: (state: unknown, _unused: string, url?: string | null) => {
			this.calls.push("pushState");
			this.#fire({ navigationType: "push", info: undefined });
			this.entries.splice(this.index + 1);
			this.entries.push({ url: url ?? this.url, state, key: this.#key() });
			this.index += 1;
			this.#land();
		},
		replaceState: (state: unknown, _unused: string, url?: string | null) => {
			this.calls.push("replaceState");
			this.#fire({ navigationType: "replace", info: undefined });
			const entry = this.entries[this.index]!;
			entry.state = state;
			entry.url = url ?? entry.url;
			this.#land();
		},
	};

	readonly navigation = {
		currentEntry: null as { readonly key: string } | null,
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
				this.index = to;
				this.#land();
				settle!.resolve();
			}, 0);
			this.#traversal = { timer, abort: () => settle!.reject(new Error("AbortError")) };
			return { committed, finished: committed };
		},
		addEventListener: (type: string, listener: (event: NavigationEvent) => void) => {
			if (type === "navigate") this.#navigate.push(listener);
			else this.#changed.push(() => listener({ navigationType: "", info: undefined }));
		},
	} satisfies HistoryNavigation;

	constructor(entries: readonly { readonly url: string; readonly state?: unknown }[], index = entries.length - 1) {
		this.entries = entries.map(({ url, state }) => ({ url, state: state ?? null, key: this.#key() }));
		this.index = index;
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

	requestAnimationFrame(callback: () => void): number {
		this.#frames.push(callback);
		return this.#frames.length;
	}

	/** Paints `count` frames: each runs the callbacks asked for before it (one asked during a frame runs in the next). */
	paint(count = 2): void {
		for (let frame = 0; frame < count; frame++) for (const callback of this.#frames.splice(0)) callback();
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
		this.index = Math.max(0, Math.min(this.entries.length - 1, this.index + delta));
		this.#land();
	}

	/** The depth of the entry shown (0: the base entry), from its sheet marker. */
	depth(): number {
		const state = this.history.state as { p4sheet?: { depth: number } } | null;
		return state?.p4sheet?.depth ?? 0;
	}

	#key(): string {
		this.#keys += 1;
		return `e${this.#keys - 1}`;
	}

	#fire(event: NavigationEvent): void {
		for (const listener of this.#navigate) listener(event);
	}

	#land(): void {
		this.#sync();
		for (const listener of this.#changed) listener();
	}

	#sync(): void {
		const entry = this.entries[this.index]!;
		this.history.state = entry.state;
		this.navigation.currentEntry = { key: entry.key };
	}
}

/** The next task: what was queued before it (a traversal's, and its commit's reactions) has run. */
export function turn(): Promise<void> {
	return new Promise((done) => setTimeout(done, 0));
}
