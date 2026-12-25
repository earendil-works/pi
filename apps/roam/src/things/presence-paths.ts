// Each asker's paths to presence (target §8, "Inert ancestors"): the workspaces from the root to where they're present.
// A workspace on such a path where they aren't present is held inert (fewer members, its children shown toward them).
// Built from the asker's role rows and those workspaces' lines: O(rows x depth), counted. Kept while held and built
// again inside every commit that can change it, before the views settle: what a view and an admission read is the
// commit's.

import type {
	Context,
	FollowAttachment,
	FollowObserver,
	PersonId,
	SessionId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type AccessRules, partyKeysOf, type Who } from "./access-rules.ts";
import type { Caches } from "./caches.ts";
import { asThing, partyKey } from "./contract.ts";
import type { ListWatches } from "./list-watches.ts";
import { thingsPlugin } from "./plugin.ts";
import { NO_PARENT } from "./tables.ts";

/** The telemetry names this module counts under, the things layer's (target §2, "Names"). */
const WORLD_PATHS = thingsPlugin.id("world-paths");

/** Whose paths: a person, or a session's agent (its party: the session's agent is present where it is put in). */
export type PathAsker =
	| { readonly kind: "person"; readonly person: PersonId }
	| { readonly kind: "agent"; readonly session: SessionId };

/** A hold of one asker's paths: whether a workspace is on one of them now, and its release. */
export type PathsHold = { has(workspace: WorkspaceId): boolean; release(): void };

/** Told, inside a commit, workspace `workspace` that came onto its asker's paths or left them with it. */
export type PathsTold = (workspace: WorkspaceId) => void;

/** One asker's paths while held: the set, its holders, its admissions' observers, its watch's removal. */
type Entry = {
	readonly asker: PathAsker;
	set: ReadonlySet<WorkspaceId>;
	/** Each hold, with what it is told a change by (none: it reads the set alone). */
	readonly holds: Set<{ readonly told: PathsTold | undefined }>;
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

	/**
	 * Holds `asker`'s paths (built now when nobody held them) until `release`; `told`, if given, with each workspace a
	 * commit puts on them or takes off, before the World's views take that commit in.
	 */
	hold(asker: PathAsker, told?: PathsTold): PathsHold {
		const entry = this.#entry(asker);
		const hold = { told };
		entry.holds.add(hold);
		return {
			has: (workspace) => entry.set.has(workspace),
			release: () => {
				if (entry.holds.delete(hold)) this.#drop(entry);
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
		const entry: Entry = { asker, set: NONE, holds: new Set(), observers: new Set(), unwatch: () => {} };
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
		if (entry.holds.size > 0 || entry.observers.size > 0) return;
		entry.unwatch();
		this.#entries.delete(askerKey(entry.asker));
	}

	/** Builds `entry`'s paths again and tells its holds what came and went, and each observer whose answer changed. */
	#ask(entry: Entry): void {
		const before = entry.set;
		const now = this.#build(entry.asker);
		entry.set = now;
		for (const { told } of entry.holds) {
			if (told === undefined) continue;
			for (const workspace of before) if (!now.has(workspace)) told(workspace);
			for (const workspace of now) if (!before.has(workspace)) told(workspace);
		}
		for (const watching of entry.observers) {
			const on = now.has(watching.workspace);
			if (on === watching.last) continue;
			watching.last = on;
			watching.observer.advance({ kind: "value", value: on, ops: [["r", on]], retired: false }, this.#context);
		}
	}

	/**
	 * `asker`'s paths now: every workspace at or above one where a role row or an elevation of their parties gives them
	 * a role (presence comes down from there, so these are every path's lowest starts), and at or above the place of a
	 * thing a row gives them a role on.
	 */
	#build(asker: PathAsker): ReadonlySet<WorkspaceId> {
		this.#context.telemetry.metrics?.counter(WORLD_PATHS).add(1);
		const rules = this.#rules;
		const who = rules.who(asker);
		const set = new Set<WorkspaceId>();
		const c = this.#c;
		const from = (start: WorkspaceId | undefined) => {
			// Up to the root, or to a workspace another path put in already (everything above it is in too).
			for (
				let line = start ?? NO_PARENT;
				line !== NO_PARENT && !set.has(line);
				line = c.workspaces.get({ workspace: line })?.parent ?? NO_PARENT
			)
				set.add(line);
		};
		for (const party of partyKeysOf(who)) {
			for (const { at, role } of c.roles.index("byParty").get(party).values()) {
				if (role !== "none") from(this.#startOf(at as WorkspaceId, who));
			}
			// An elevation makes them present at its place, as an Admin row does.
			for (const { at } of c.elevations.index("byParty").get(party).values()) from(this.#startOf(at, who));
		}
		return set;
	}

	/**
	 * Where a row at `at` starts a path of `who`'s: the workspace itself where they have a role there, a thing's place
	 * where they have a role on it (seen at its place); none where the row decides nothing for them (a None nearer, a
	 * Private place between).
	 */
	#startOf(at: WorkspaceId, who: Who): WorkspaceId | undefined {
		const rules = this.#rules;
		if (this.#c.workspaces.get({ workspace: at }) !== undefined) {
			return rules.presentAt(at, who) ? at : undefined;
		}
		const thing = asThing(at);
		const place = this.#c.places.get({ thing })?.workspace;
		if (place === undefined) return undefined;
		const given = rules.available(place, thing);
		if (given === undefined) return undefined;
		return rules.roleOn(who, place, thing, given).role === "none" ? undefined : place;
	}
}

/** An asker's key among the entries: its party's key. */
function askerKey(asker: PathAsker): string {
	return partyKey(asker);
}
