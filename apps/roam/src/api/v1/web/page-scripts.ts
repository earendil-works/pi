// Whether a page's plugin code is behind what the server published: its new scripts are on their way, or being applied.
// Chord's client fetches a new set's scripts one by one (again after a pause when one didn't load) and only then says
// that it applies them (`reloadState`), so a slow download is known by what it works on: it takes the sets in the order
// the scripts object shows them, one at a time, skipping to the newest. Once one didn't load that is a guess, so the page
// counts as behind until it loads again. Followed from the page's start on (`page.tsx`); a page that isn't followed (a
// component test's) has the code it was made with.

import { type Host, reloadState, type ScriptSet, type ScriptsState, WebScripts } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT, type Principal } from "../index.ts";
import type { Reloads } from "./held-store.ts";

/** One page's plugin scripts (see the file's head). */
export class PageScripts {
	readonly #reloads: Reloads;
	readonly #listeners = new Set<() => void>();
	/** The set the page runs; the one its client fetches or applies, and the one shown since. */
	#runs: ScriptSet | undefined;
	#taking: ScriptSet | undefined;
	#next: ScriptSet | undefined;
	/** Whether a set didn't load once: what the client works on is not known from then on. */
	#lost = false;
	/** The newest state shown, read before an apply's move: it may come before the watch's word of its set. */
	#shown: () => ScriptsState = () => BUILDING;

	constructor(reloads: Reloads) {
		this.#reloads = reloads;
		reloads.subscribe(() => {
			this.#look();
			if (!reloads.read().applying) this.#applied();
			this.#tell();
		});
	}

	/** Whether new code is on its way to the page, or may be. */
	behind(): boolean {
		return this.#lost || this.#taking !== undefined || this.#reloads.read().applying;
	}

	/** Calls `changed` whenever `behind` may answer otherwise, until the returned call. */
	subscribe(changed: () => void): () => void {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	}

	/** Follows the scripts `shown` gives now, `watch` telling of each later one; `started`: whether the page loaded a file. */
	follow(shown: () => ScriptsState, started: (combined: string) => boolean): void {
		this.#shown = shown;
		const first = shown();
		if (first.kind === "built" && started(first.set.combined)) this.#runs = first.set;
		this.look();
	}

	/** The scripts object may show another set. */
	look(): void {
		this.#look();
		this.#tell();
	}

	/**
	 * The page's client could not load a set. It tries again, or goes on with a newer one, and doesn't say which an apply
	 * was of: the page counts as behind until it loads again.
	 */
	failed(): void {
		this.#lost = true;
		this.#tell();
	}

	#look(): void {
		const state = this.#shown();
		if (state.kind !== "built") return;
		const { set } = state;
		if (set === this.#next || set === this.#taking) return;
		if (this.#taking === undefined) this.#take(set);
		else this.#next = sameScripts(set, this.#taking) ? undefined : set;
	}

	/** The client's apply ended: the page runs what it took, and its client goes on with the newest. */
	#applied(): void {
		if (this.#taking === undefined) return;
		const next = this.#next;
		this.#runs = this.#taking;
		this.#taking = undefined;
		if (next !== undefined) this.#take(next);
	}

	/** The client works on `set` now, unless the page runs its scripts. */
	#take(set: ScriptSet): void {
		this.#taking = sameScripts(set, this.#runs) ? undefined : set;
		this.#next = undefined;
	}

	#tell(): void {
		for (const listener of this.#listeners) listener();
	}
}

const BUILDING: ScriptsState = { kind: "building" };

/** Whether `a` and `b` are the same plugins' scripts, in their one order (by name). */
function sameScripts(a: ScriptSet, b: ScriptSet | undefined): boolean {
	return (
		a === b ||
		(b !== undefined &&
			a.plugins.length === b.plugins.length &&
			a.plugins.every(({ name, digest }, at) => name === b.plugins[at]!.name && digest === b.plugins[at]!.digest))
	);
}

/** Each page host's scripts. */
const SCRIPTS = new WeakMap<object, PageScripts>();

/** `host`'s scripts, made at their first use. */
export function pageScriptsOf<P extends Principal>(host: Host<P>): PageScripts {
	let scripts = SCRIPTS.get(host);
	if (scripts === undefined) {
		scripts = new PageScripts(reloadState(host));
		SCRIPTS.set(host, scripts);
	}
	return scripts;
}

/**
 * Follows `host`'s scripts for the page's life, over the client's own hold of them (no message of its own); the page
 * started with the file its document names.
 */
export function followPageScripts<P extends Principal>(host: Host<P>): void {
	const scripts = pageScriptsOf(host);
	const shown = host.hold(WebScripts, {}, BACKGROUND_CONTEXT);
	void shown.scripts
		.watch(BACKGROUND_CONTEXT)
		.then((handle) => {
			scripts.follow(
				() => shown.scripts.value as ScriptsState,
				(combined) => [...document.scripts].some((script) => script.getAttribute("src") === combined),
			);
			handle.start(async () => scripts.look());
		})
		// The page's host closed: nobody reads it any more.
		.catch(() => {});
}
