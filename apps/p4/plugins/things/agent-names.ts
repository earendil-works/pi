// A page's named agents (`useNames().agent`, B4): the hidden-names rule (decision 96) is `Workspace`'s admission, so a
// session's agent is named through a hold of the session's `Workspace`: one per distinct session some rendered
// component names, shared by all of them, its name shown while the hold is live (kept while it loads again after it
// was live), gone when denied or ended, and released after the last component names it no more. One store per page
// host, kept for the host's life.

import { BACKGROUND_CONTEXT, type Host, type P4Principal, type Reference } from "@earendil-works/p4/v1";
import { watchStore } from "@earendil-works/p4/v1/web";
import { Workspace } from "./workspace.ts";

/** The agent names of `host`'s page: made at its first use, gone with the host. */
export function agentNamesOf(host: Host<P4Principal>): AgentNames {
	let names = pages.get(host);
	if (names === undefined) {
		names = new AgentNames(host);
		pages.set(host, names);
	}
	return names;
}

/** Each page host's agent names (a cache keyed by its owner, the host). */
const pages = new WeakMap<Host<P4Principal>, AgentNames>();

/** One named session: its hold, how many rendered components name it, the stops of its watches, the name shown. */
type Named = {
	readonly ref: Reference<typeof Workspace>;
	count: number;
	readonly stops: (() => void)[];
	shown: string | undefined;
};

/**
 * A page's named sessions: one `Workspace` hold per session while some component names it, its name followed (shown
 * while live, kept while it loads again after it was live, gone when denied or ended); listeners hear every change.
 */
export class AgentNames {
	readonly #host: Host<P4Principal>;
	readonly #named = new Map<string, Named>();
	readonly #listeners = new Set<() => void>();
	#version = 0;

	constructor(host: Host<P4Principal>) {
		this.#host = host;
	}

	/** Subscribes `listener` to every change of a name (`useSyncExternalStore`'s subscribe). */
	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** A number that changes with every change of a name (`useSyncExternalStore`'s snapshot). */
	readonly version = (): number => this.#version;

	/** The name shown for `session`; `undefined` while it is not held, loads, or the reader is not present there. */
	name(session: string): string | undefined {
		return this.#named.get(session)?.shown;
	}

	/** One more component names `session`: held at the first. */
	acquire(session: string): void {
		const found = this.#named.get(session);
		if (found !== undefined) {
			found.count++;
			return;
		}
		const ref = this.#host.hold(Workspace, { workspace: session }, BACKGROUND_CONTEXT);
		const entry: Named = { ref, count: 1, stops: [], shown: undefined };
		this.#named.set(session, entry);
		const state = watchStore(ref.state);
		const info = watchStore(ref.info);
		const changed = () => {
			const now = state.snapshot();
			const shown = now?.kind === "live" ? info.snapshot()?.name : now?.kind === "loading" ? entry.shown : undefined;
			if (shown === entry.shown) return;
			entry.shown = shown;
			this.#changed();
		};
		entry.stops.push(state.subscribe(changed), info.subscribe(changed));
	}

	/** One component names `session` no more: released after the last. */
	release(session: string): void {
		const found = this.#named.get(session);
		if (found === undefined || --found.count > 0) return;
		this.#named.delete(session);
		for (const stop of found.stops) stop();
		found.ref.release();
		if (found.shown !== undefined) this.#changed();
	}

	/** A name changed: a new version, every listener told. */
	#changed(): void {
		this.#version++;
		for (const listener of this.#listeners) listener();
	}
}
