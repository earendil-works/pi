// Each asker's paths to presence (target §8, "Inert ancestors"): the workspaces on a path from the root to a workspace
// where the asker is present (a person, a session's agent). A workspace on such a path where they aren't present
// themselves is held inert: `Workspace` admits them with fewer members, and a children list shows it toward their
// presence. Built from the asker's member rows (`members.byParty` over their party keys) where they are present, and
// those workspaces' lines up to the root: O(memberships x depth), counted (`things.world.paths`). Kept while held (an
// admission's source, a children view of the asker) and built again whenever a commit can change it
// (`list-watches.ts`: a member or switch row of their parties, their groups, a line moved, gone or made private),
// inside the commit, before the views settle: what a view and an admission read of it is the commit's.

import type {
	Context,
	FollowAttachment,
	FollowObserver,
	PersonId,
	SessionId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { type AccessRules, partyKeysOf } from "./access-rules.ts";
import type { Caches } from "./caches.ts";
import { partyKey } from "./contract.ts";
import type { ListWatches } from "./list-watches.ts";
import { thingsPlugin } from "./plugin.ts";
import { NO_PARENT } from "./tables.ts";

/** The telemetry names this module counts under, the things plugin's (target §2, "Names"). */
const WORLD_PATHS = thingsPlugin.id("world-paths");

/** Whose paths: a person, or a session's agent (its party: the session's agent is present where it is put in). */
export type PathAsker =
	| { readonly kind: "person"; readonly person: PersonId }
	| { readonly kind: "agent"; readonly session: SessionId };

/** A hold of one asker's paths: whether a workspace is on one of them now, and its release. */
export type PathsHold = { has(workspace: WorkspaceId): boolean; release(): void };

/** One asker's paths while held: the set, its holders, its admissions' observers, its watch's removal. */
type Entry = {
	readonly asker: PathAsker;
	set: ReadonlySet<WorkspaceId>;
	holds: number;
	readonly observers: Set<OnPathObserver>;
	unwatch: () => void;
};

/** An admission's source following whether `workspace` is on its asker's paths: what it told last. */
type OnPathObserver = { readonly workspace: WorkspaceId; readonly observer: FollowObserver<unknown>; last: boolean };

const NONE: ReadonlySet<WorkspaceId> = new Set();

/** The paths of the askers held, built over the access rules and the caches, asked again through `watches`. */
export class PresencePaths {
	readonly #rules: AccessRules;
	readonly #c: Caches;
	readonly #watches: ListWatches;
	readonly #context: Context;
	readonly #entries = new Map<string, Entry>();

	constructor(rules: AccessRules, c: Caches, watches: ListWatches, context: Context) {
		this.#rules = rules;
		this.#c = c;
		this.#watches = watches;
		this.#context = context;
	}

	/** How many askers' paths are held (a test's view of what is kept). */
	get size(): number {
		return this.#entries.size;
	}

	/** Holds `asker`'s paths (built now when nobody held them) until `release`. */
	hold(asker: PathAsker): PathsHold {
		const entry = this.#entry(asker);
		entry.holds++;
		let released = false;
		return {
			has: (workspace) => entry.set.has(workspace),
			release: () => {
				if (released) return;
				released = true;
				entry.holds--;
				this.#drop(entry);
			},
		};
	}

	/**
	 * Attaches `observer` to whether `workspace` is on `asker`'s paths: answers it now, and tells each change from then
	 * on, in the commit that made it, until `detach`.
	 */
	attach(workspace: WorkspaceId, asker: PathAsker, observer: FollowObserver<unknown>): FollowAttachment<boolean> {
		const entry = this.#entry(asker);
		const watching: OnPathObserver = { workspace, observer, last: entry.set.has(workspace) };
		entry.observers.add(watching);
		return {
			value: watching.last,
			detach: () => {
				if (entry.observers.delete(watching)) this.#drop(entry);
			},
		};
	}

	/**
	 * The World closed: every observer ended `failed` with `error` (its source attaches again to the next World), every
	 * watch unfiled.
	 */
	close(error: unknown): void {
		const entries = [...this.#entries.values()];
		this.#entries.clear();
		for (const entry of entries) {
			entry.unwatch();
			for (const { observer } of entry.observers) observer.end({ kind: "failed", error });
		}
	}

	/** `asker`'s entry: the one held, else built and filed now. */
	#entry(asker: PathAsker): Entry {
		const key = askerKey(asker);
		const held = this.#entries.get(key);
		if (held !== undefined) return held;
		const entry: Entry = { asker, set: NONE, holds: 0, observers: new Set(), unwatch: () => {} };
		entry.set = this.#build(asker);
		entry.unwatch = this.#watches.paths({
			person: asker.kind === "person" ? asker.person : undefined,
			parties: partyKeysOf(this.#rules.who(asker)),
			ask: () => this.#ask(entry),
		});
		this.#entries.set(key, entry);
		return entry;
	}

	/** Forgets `entry` once nothing holds or follows it. */
	#drop(entry: Entry): void {
		if (entry.holds > 0 || entry.observers.size > 0) return;
		entry.unwatch();
		this.#entries.delete(askerKey(entry.asker));
	}

	/** Builds `entry`'s paths again and tells each observer whose answer changed. */
	#ask(entry: Entry): void {
		entry.set = this.#build(entry.asker);
		for (const watching of entry.observers) {
			const now = entry.set.has(watching.workspace);
			if (now === watching.last) continue;
			watching.last = now;
			watching.observer.advance({ kind: "value", value: now, ops: [["r", now]], retired: false }, this.#context);
		}
	}

	/**
	 * `asker`'s paths now: every workspace at or above one where a member row of their parties puts them and they are
	 * present (presence comes down from there, so these are every path's lowest starts). An owner is present wherever a
	 * workspace exists: no path is inert for them, nothing is built.
	 */
	#build(asker: PathAsker): ReadonlySet<WorkspaceId> {
		this.#context.telemetry.metrics?.counter(WORLD_PATHS).add(1);
		const who = this.#rules.who(asker);
		if (who.everything) return NONE;
		const set = new Set<WorkspaceId>();
		const c = this.#c;
		for (const party of partyKeysOf(who)) {
			for (const { workspace } of c.members.index("byParty").get(party).values()) {
				// The member row just read is the seed: present there unless cut off or hidden (no search of the parties).
				if (set.has(workspace) || !this.#rules.presentThroughMember(workspace, who, party)) continue;
				// Up to the root, or to a workspace another path put in already (everything above it is in too).
				for (
					let at = workspace;
					at !== NO_PARENT && !set.has(at);
					at = c.workspaces.get({ workspace: at })?.parent ?? NO_PARENT
				)
					set.add(at);
			}
		}
		return set;
	}
}

/** An asker's key among the entries: its party's key. */
function askerKey(asker: PathAsker): string {
	return partyKey(asker);
}
