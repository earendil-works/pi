// The page's history, one owner per page (target §21 "Back, reload, links"): every move of the history (a route's push
// or replace, a sheet's entry pushed or left) goes through `PageHistory`, in order, so none times itself around
// another. A browser's back transition (Chrome on Android, Safari's swipe) shows an entry as it was last painted, so a
// move that leaves an entry waits until no menu is on screen (`usePopup` registers one) and the page has been painted
// since what it shows last changed; a replace leaves no entry behind and runs at once, after a traversal still pending
// so that it lands on the entry the page goes to. The browser's Navigation API (required: Chrome 102, Safari 26.2,
// Firefox 147; the page's entry checks for it) tells of every move before it commits, the person's Back and Forward
// among them: one of theirs drops every move still pending and closes the menus on screen. A traversal goes to an entry
// by its key (`navigation.traverseTo`), the next move waiting for its commit. The API can't hold a move back until a
// paint before it starts (Safari has no precommit handlers), so the paint wait and the pending moves are this file's.
// A callback never runs while its operation is mid-update: a push's `painted` or `dropped`, a menu's close, a sheet's
// `ended` and each of its subscribers' notices are collected (`later`) and called once the outermost operation
// (`operation`: each of the owner's and the sheets' entry points, and the events they follow) has written all its state
// and queued all its moves, also when it threw, so a callback starts from a coherent state and what it asks is queued
// after them, never erased. Each is called on its own: a throw is reported, the next is still called. The
// sheets' closer is no callback but part of a navigation: its traversals queue before the navigation's push. Browser
// only; the owner takes the window it works on, so its tests give it a recorded one.

import { useEffect, useRef, useState } from "react";
import { BACKGROUND_CONTEXT, reportError } from "./index.ts";

/** What the owner uses of the page's Navigation API. */
export type HistoryNavigation = {
	readonly currentEntry: { readonly key: string } | null;
	traverseTo(
		key: string,
		options: { readonly info: unknown },
	): { readonly committed?: Promise<unknown>; readonly finished?: Promise<unknown> };
	addEventListener(type: "navigate", listener: (event: NavigationEvent) => void): void;
	addEventListener(type: "currententrychange", listener: () => void): void;
};

/** What the owner reads of a `navigate` event. */
export type NavigationEvent = { readonly navigationType: string; readonly info: unknown };

/** What the owner uses of the page's window: its history, its navigation and its frames. */
export type HistoryWindow = {
	readonly history: Pick<History, "state" | "pushState" | "replaceState">;
	readonly navigation: HistoryNavigation;
	requestAnimationFrame(callback: () => void): unknown;
};

/** An entry's state as a move writes it, from the current entry's state (any page code's: a trust boundary). */
export type EntryState = (current: unknown) => object;

/** What waits on a sheet's push: `painted` once a frame was painted after it, else `dropped` (also when refused). */
export type AfterPush = { readonly painted: () => void; readonly dropped: () => void };

/** A menu's root props (Elanor's `Menu.Root`, `ContextMenu.Root`, the switcher's): its open state, registered. */
export type Popup = {
	readonly open: boolean;
	readonly onOpenChange: (open: boolean) => void;
	readonly onOpenChangeComplete: (open: boolean) => void;
};

/**
 * A menu whose items move the history: spread on its root. While it is open (until its closing has finished) the page's
 * history moves nothing that leaves an entry; a navigation closes it, then moves once the closed menu has been painted.
 */
export function usePopup(): Popup {
	const history = historyOf(window);
	const [open, setOpen] = useState(false);
	const release = useRef<(() => void) | undefined>(undefined);
	// A menu gone while open no longer holds the history.
	useEffect(
		() => () => {
			release.current?.();
			release.current = undefined;
		},
		[],
	);
	return {
		open,
		onOpenChange: (next) => {
			// Every opening registers anew, also one during the closing animation (the menu still registered): a pick
			// of the closing menu is dropped, and the gate stays shut since it is registered again at once.
			if (next) {
				release.current?.();
				release.current = history.popup(() => setOpen(false));
			}
			setOpen(next);
		},
		// The menu is gone from the page once its closing (its animation) has finished.
		onOpenChangeComplete: (next) => {
			if (next) return;
			release.current?.();
			release.current = undefined;
		},
	};
}

/** A move waiting its turn. */
type Move =
	| { readonly kind: "push"; readonly url: string | undefined; readonly state: EntryState; readonly after?: AfterPush }
	| { readonly kind: "replace"; readonly url: string | undefined; readonly state: EntryState }
	| { readonly kind: "traverse"; readonly key: string };

/** The `info` the owner's own traversals carry: a `navigate` event without it is someone else's (the person's). */
const OWN = Symbol("p4.history");

/**
 * The page's one owner of its history moves (see the file's head). Moves run in the order asked, but a replace: at
 * once, or after a pending traversal (and the replaces asked before it), ahead of a pending push. One that leaves an
 * entry (a push, a traversal) only while no menu is registered and the page was painted since it last changed (each
 * move, each popup shown or hidden, each `changed()`: two animation frames, the first running before the paint); a
 * traversal holds the moves after it until it committed. The person's traversal drops every pending move, a newer
 * push the pushes still pending, and a menu opening those too.
 */
export class PageHistory {
	readonly #window: HistoryWindow;
	#moves: Move[] = [];
	/** Pushes made and waiting for a frame painted after them. */
	#painting: AfterPush[] = [];
	#traversing = false;
	#painted = true;
	/** The paint wait's turn: a change meanwhile starts a new one. */
	#frame = 0;
	readonly #popups = new Set<() => void>();
	readonly #closers = new Set<() => void>();
	#ownTraversal = false;
	/** How deep in operations the owner is, and the callbacks they produced (see the file's head). */
	#depth = 0;
	readonly #later: (() => void)[] = [];

	constructor(window: HistoryWindow) {
		this.#window = window;
		window.navigation.addEventListener("navigate", (event) =>
			this.operation(() => {
				this.#ownTraversal = event.navigationType === "traverse" && event.info === OWN;
				if (event.navigationType !== "traverse" || event.info === OWN) return;
				// The person moved: what was asked is dropped, and an open menu closes (it belongs to the page left).
				this.#dropAll();
				for (const close of this.#popups) this.later(close);
			}),
		);
	}

	/**
	 * Runs `operation` as one of the owner's: the callbacks it and the operations inside it produce (`later`) run once
	 * the outermost one has ended, its state written and its moves queued.
	 */
	operation<T>(operation: () => T): T {
		this.#depth += 1;
		try {
			return operation();
		} finally {
			// Also when the operation threw (a history write the browser refused): its error goes on, the owner goes on.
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
	 * A navigation to `url`: what is open on the page closes first (every popup, and whatever `onNavigate` registered:
	 * the sheets, whose entries are left), then the new entry is pushed once that has been painted. A push still
	 * pending is dropped: the newest wins.
	 */
	push(url: string, state: EntryState): void {
		this.operation(() => {
			this.#dropPushes();
			for (const close of this.#closers) close();
			for (const close of this.#popups) this.later(close);
			this.#ask({ kind: "push", url, state });
		});
	}

	/**
	 * A sheet's entry over the current one (the same address); `after` learns whether it was painted or dropped. A
	 * push still pending is dropped. Answers a cancel, which takes the push out of the queue if it is still there.
	 */
	pushSheet(state: EntryState, after: AfterPush): () => void {
		const move: Move = { kind: "push", url: undefined, state, after };
		this.operation(() => {
			this.#dropPushes();
			this.#ask(move);
		});
		return () => {
			this.#painting = this.#painting.filter((waiting) => waiting !== after);
			const at = this.#moves.indexOf(move);
			if (at !== -1) this.#moves.splice(at, 1);
		};
	}

	/**
	 * The current entry's address and state in place: at once, or, while a traversal is pending, right after it and the
	 * replaces asked before (ahead of any push), so it lands on the entry the page goes to.
	 */
	replace(url: string | undefined, state: EntryState): void {
		this.operation(() => {
			const move: Move = { kind: "replace", url, state };
			const traversal = this.#moves.findLastIndex((pending) => pending.kind === "traverse");
			if (traversal === -1 && !this.#traversing) {
				this.#make(move);
				return;
			}
			// After the traversal and the replaces asked before this one: in the order asked.
			let at = traversal + 1;
			while (this.#moves[at]?.kind === "replace") at += 1;
			this.#moves.splice(at, 0, move);
		});
	}

	/** A traversal to the entry `key` (a sheet's close: the entry below it), in order. */
	traverse(key: string): void {
		this.operation(() => this.#ask({ kind: "traverse", key }));
	}

	/** Registers a menu on screen until the returned release; `close` closes it. A push still pending is dropped. */
	popup(close: () => void): () => void {
		this.operation(() => {
			this.#dropPushes();
			this.#popups.add(close);
			this.changed();
		});
		return () => {
			if (this.#popups.delete(close)) this.changed();
		};
	}

	/**
	 * Whether the page's latest navigation is a traversal of the owner's own (one it queued, landing where it was told),
	 * not the person's Back or Forward, a reload's or another move: the sheets repair a dead entry only after those. It
	 * holds where the sheets read it, since a navigation's `navigate` event fires before its `currententrychange`.
	 */
	get ownTraversal(): boolean {
		return this.#ownTraversal;
	}

	/** Registers what a navigation closes first: the sheets' coordinator, which lives as long as the window. */
	onNavigate(close: () => void): void {
		this.#closers.add(close);
	}

	/** What the page shows changed (a sheet shown or hidden): a move leaving an entry waits until it was painted. */
	changed(): void {
		this.#painted = false;
		const frame = ++this.#frame;
		this.#window.requestAnimationFrame(() =>
			this.#window.requestAnimationFrame(() =>
				this.operation(() => {
					if (frame !== this.#frame) return;
					this.#painted = true;
					for (const waiting of this.#painting.splice(0)) this.later(waiting.painted);
					this.#run();
				}),
			),
		);
	}

	#ask(move: Move): void {
		this.#moves.push(move);
		this.#run();
	}

	/** Runs the pending moves whose turn it is (see the class's doc). */
	#run(): void {
		while (this.#moves.length > 0 && !this.#traversing) {
			const move = this.#moves[0]!;
			if (move.kind !== "replace" && (this.#popups.size > 0 || !this.#painted)) return;
			this.#moves.shift();
			this.#make(move);
		}
	}

	/** Makes `move` on the window's history. */
	#make(move: Move): void {
		const { history, navigation } = this.#window;
		switch (move.kind) {
			case "push":
			case "replace": {
				const state = move.state(history.state);
				try {
					if (move.kind === "push") history.pushState(state, "", move.url);
					else history.replaceState(state, "", move.url);
				} catch (error) {
					// Refused (WebKit past 100 history calls in 10 s, Firefox past its state's size): a write's third
					// outcome. The move is dropped (a push's waiter told so), the error reported, and the queue goes on.
					if (move.kind === "push" && move.after !== undefined) this.later(move.after.dropped);
					reportError("p4 web: the browser refused a history write", error, BACKGROUND_CONTEXT);
					return;
				}
				if (move.kind === "push" && move.after !== undefined) this.#painting.push(move.after);
				break;
			}
			case "traverse": {
				if (navigation.currentEntry?.key === move.key) return;
				this.#traversing = true;
				// The API always answers both promises; the DOM types mark a WebIDL dictionary's members optional.
				const { committed, finished } = navigation.traverseTo(move.key, { info: OWN });
				// Aborted by the person's own traversal (which dropped what was pending) or refused (the entry is gone):
				// either way the next move's turn. `finished` settles as `committed` does; nothing waits on it.
				const over = () =>
					this.operation(() => {
						this.#traversing = false;
						this.#run();
					});
				committed!.then(over, over);
				finished!.catch(() => undefined);
				break;
			}
		}
		this.changed();
	}

	/** The person moved the history: every pending move is dropped, and every push's wait for its paint. */
	#dropAll(): void {
		for (const move of this.#moves.splice(0))
			if (move.kind === "push" && move.after !== undefined) this.later(move.after.dropped);
		for (const waiting of this.#painting.splice(0)) this.later(waiting.dropped);
	}

	/** Drops the pushes still pending (a newer push, a menu opening). */
	#dropPushes(): void {
		const kept: Move[] = [];
		for (const move of this.#moves) {
			if (move.kind !== "push") kept.push(move);
			else if (move.after !== undefined) this.later(move.after.dropped);
		}
		this.#moves = kept;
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

/** Calls `callback` on its own: a throw is reported, and the callbacks after it are still called. */
function deliver(callback: () => void): void {
	try {
		callback();
	} catch (error) {
		reportError("p4 web: a history callback failed", error, BACKGROUND_CONTEXT);
	}
}
