// What a session's agent parts reported (`agent-parts.ts`, `installs.ts`), so a failure that lasts is reported once
// and one that comes back after working is reported again. Kept by slot (a kind's name, `plugin <name>`, `own <name>`):
// each call into its code or check of what it gives that failed and has not worked since, and the entries of each list
// it gives that are refused now. So it holds no more than the slots there are and what they give now: a slot gone takes
// its entries along, and a list given again keeps only its entries refused then.

import { BACKGROUND_CONTEXT, reportError, type SessionId } from "@earendil-works/p4/v1";
import type { InstallWhy } from "./installs.ts";

/**
 * A call into a slot's code, or a check of what it gives, that can fail: its part, its kind's tools' declaration, its
 * effect, `ready`, `env`, the namespace its code-mode tools need, the stop of what its part follows; and the install of
 * its extension (Durable refused it, another source owns its name, it went in without tools another extension owns).
 */
export type Why = "part" | "kind tools" | "effect" | "ready" | "env" | "namespace" | "stop" | InstallWhy;

/**
 * A list a slot gives whose entries are checked one by one, by name: its own tools (a part's, an always-installed
 * extension's), its kind's tools, its providers.
 */
export type Listed = "tools" | "kind tools" | "providers";

/** What one slot reported and has not worked since. */
type Held = { readonly failed: Set<Why>; readonly refused: Map<Listed, ReadonlySet<string>> };

/** No entries refused. */
export const NO_REFUSALS: ReadonlyMap<string, unknown> = new Map();

/** A session's reports about its slots (see the file's head). */
export class Reports {
	readonly #session: SessionId;
	readonly #held = new Map<string, Held>();

	/** The reports of session `session`'s agent parts. */
	constructor(session: SessionId) {
		this.#session = session;
	}

	/** `why` of slot `key` failed with `error`: reported, unless it failed before and has not worked since. */
	failed(key: string, why: Why, error: unknown): void {
		const held = this.#of(key);
		if (held.failed.has(why)) return;
		held.failed.add(why);
		this.#tell(key, error);
	}

	/** `why` of slot `key` worked: its next failure is reported again. */
	worked(key: string, why: Why): void {
		this.#held.get(key)?.failed.delete(why);
	}

	/**
	 * The entries of `list` slot `key` gives now that are refused, by name with why (`now`): one not refused before is
	 * reported, one no longer refused is forgotten (refused again later, it is reported again).
	 */
	refused(key: string, list: Listed, now: ReadonlyMap<string, unknown>): void {
		const before = this.#held.get(key)?.refused.get(list);
		for (const [name, error] of now) if (!before?.has(name)) this.#tell(key, error);
		if (now.size > 0) this.#of(key).refused.set(list, new Set(now.keys()));
		else this.#held.get(key)?.refused.delete(list);
	}

	/** Slot `key` is gone: nothing it reported is kept (back again, its failures are reported anew). */
	gone(key: string): void {
		this.#held.delete(key);
	}

	/** Slot `key`'s entry, made at its first report. */
	#of(key: string): Held {
		let held = this.#held.get(key);
		if (held === undefined) {
			held = { failed: new Set(), refused: new Map() };
			this.#held.set(key, held);
		}
		return held;
	}

	#tell(key: string, error: unknown): void {
		reportError(`p4 harness: session ${this.#session}: ${key}`, error, BACKGROUND_CONTEXT);
	}
}
