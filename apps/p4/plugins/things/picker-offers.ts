// The people picker's list (`PickerList`'s `party`; target §10, §14): for each caller with a picker open, their offer
// (`picker.ts`: whom they may put in or give ticks) kept by count, commit by commit, and over it one source per
// workspace and search: the offer and that workspace's own groups, filtered by the search's words, in the picker's
// order (`PickerRowOrder`). An offer lives while a source of its caller is attached.
//
// The offer spans every workspace the caller sees people in (their region: they count there as more than a guest), so
// it is never read workspace by workspace. A party present in a region workspace X is put in at X, or present in X's
// parent (also in the region unless X is where a part of the region starts: a root, where the caller's parties are
// put in and their parent's people are not theirs to see), and not hidden at X unless hidden there. So the offer is
// what each root ends up with (its present parties less those hidden there) plus the member rows of the region's
// workspaces (no member is hidden where it is put in), one walk of each topmost root's subtree. Each offered party
// keeps a count of the roots and member rows giving it: a member row put in or taken out at X counts or uncounts
// (X's region checked now; only a counted row is uncounted), a change at or above a root recomputes what that root
// gives, and only a change of the caller's own presence (their parties' member rows and switches, their person or
// groups, a line moved, cut or switching its people default at, above or below where their parties are put in)
// computes the offer whole. An owner (and the server) is offered every person and group: the cached directory, kept
// by its persons and groups made and removed.
//
// A source re-rows only the parties a commit changed (offered or not, renamed, a session's agent's label), splicing
// them where they fall; its labels follow the hidden-names rule (`labelOf`: a session's agent by name only for a
// caller present in that session).

import {
	type CachedChange,
	type Context,
	type FollowAttachment,
	type FollowObserver,
	reportError,
	sortedSplices,
} from "@earendil-works/p4/v1";
import { type AccessRules, partyKeysOf, type Who } from "./access-rules.ts";
import type {
	Caches,
	GroupLine,
	GroupMemberLine,
	MemberLine,
	PersonLine,
	SwitchLine,
	WorkspaceLine,
} from "./caches.ts";
import { type Caller, callerKeyOf, managedByKey, partyKey, partyOf } from "./contract.ts";
import { matches } from "./fold.ts";
import { labelOf } from "./list-rows.ts";
import { type PickerRow, PickerRowOrder } from "./lists.ts";
import { managesGroup } from "./picker.ts";
import { GONE, isNamedParty } from "./rules.ts";

/** One picker's source as its object names it: the workspace it is open in, its caller, its search's folded words. */
export type PickerSource = {
	readonly list: "picker";
	readonly workspace: string;
	readonly caller: Caller;
	readonly words: readonly string[];
};

/** What the offers are kept over: the access rules (the World's, with its memos) and its caches. */
export type OfferReads = { readonly rules: AccessRules; readonly c: Caches };

/** One adopted commit's changes to the caches an offer reads. */
export type OfferCommit = {
	readonly lines: readonly CachedChange<WorkspaceLine>[];
	readonly members: readonly CachedChange<MemberLine>[];
	readonly switches: readonly CachedChange<SwitchLine>[];
	readonly persons: readonly CachedChange<PersonLine>[];
	readonly groups: readonly CachedChange<GroupLine>[];
	readonly groupMembers: readonly CachedChange<GroupMemberLine>[];
};

/** No keys: an offer's for a caller offered everything, a root's that gives no one. */
const NONE: ReadonlySet<string> = new Set();

/** Every open picker's offer and sources (see the file's head). */
export class PickerOffers {
	readonly #r: OfferReads;
	readonly #context: Context;
	/** The offers by caller key. */
	readonly #offers = new Map<string, Offer>();

	constructor(reads: OfferReads, context: Context) {
		this.#r = reads;
		this.#context = context;
	}

	/** How many offers are kept (one per caller with a picker open). */
	get size(): number {
		return this.#offers.size;
	}

	/**
	 * Attaches a picker's source: its caller's offer (computed whole when it is their first picker), its rows now, and
	 * each change told through `observer` from then on, until `detach`.
	 */
	attach(source: PickerSource, observer: FollowObserver<unknown>): FollowAttachment<readonly PickerRow[]> {
		const key = callerKeyOf(source.caller);
		let offer = this.#offers.get(key);
		if (offer === undefined) {
			offer = new Offer(source.caller);
			this.#build(offer, this.#r.rules.who(source.caller));
			this.#offers.set(key, offer);
		}
		const rows = new OfferRows(source, offer, observer);
		rows.rows = this.#rowsOf(rows, this.#r.rules.who(source.caller));
		offer.sources.add(rows);
		return { value: rows.rows, detach: () => this.#detach(rows) };
	}

	/**
	 * Follows adopted commit `commit` (in the World's `apply`, its memos dropped): each offer counted anew where the
	 * commit reached it, or computed whole for a change of its caller's own presence, and each source told the parties
	 * that changed for it, in the commit.
	 */
	apply(commit: OfferCommit): void {
		if (this.#offers.size === 0) return;
		const labels = labelsChanged(commit);
		for (const offer of this.#offers.values()) {
			const who = this.#r.rules.who(offer.caller);
			const changed = this.#change(offer, commit, who);
			if (changed === WHOLE) {
				this.#build(offer, who);
				for (const rows of offer.sources) this.#tell(rows, this.#rowsOf(rows, who));
				continue;
			}
			// A group made, renamed or removed is among the labels: a source re-rows it as its workspace's own too.
			for (const key of labels) changed.add(key);
			if (changed.size === 0) continue;
			for (const rows of offer.sources) this.#update(rows, changed, who);
		}
	}

	/** The World closed: every source ends (its lists attach to the next World's), and nothing is kept. */
	close(error: unknown): void {
		const offers = [...this.#offers.values()];
		this.#offers.clear();
		for (const offer of offers) for (const rows of offer.sources) rows.observer.end({ kind: "failed", error });
	}

	/** Stops `rows`; its offer goes with its caller's last source. */
	#detach(rows: OfferRows): void {
		const { offer } = rows;
		if (!offer.sources.delete(rows) || offer.sources.size > 0) return;
		const key = callerKeyOf(offer.caller);
		if (this.#offers.get(key) === offer) this.#offers.delete(key);
	}

	/** Computes `offer` whole for its caller as `who` (counted: `things.world.offers`). */
	#build(offer: Offer, who: Who): void {
		this.#context.telemetry.metrics?.counter("things.world.offers").add(1);
		const { c } = this.#r;
		offer.counts = new Map();
		offer.roots = new Map();
		offer.rows = new Map();
		offer.everything = who.everything;
		if (who.everything) {
			offer.keys = NONE;
			offer.places = [];
			for (const owner of [0, 1]) {
				for (const { person } of c.persons.index("byOwner").get(owner).values()) {
					count(offer, partyKey({ kind: "person", person }));
				}
			}
			for (const outside of [false, true]) {
				for (const { group } of c.groups.index("byOutside").get(outside).values()) {
					count(offer, partyKey({ kind: "group", group }));
				}
			}
			return;
		}
		const keys = partyKeysOf(who);
		offer.keys = new Set(keys);
		const places = new Map<string, WorkspaceLine>();
		for (const key of keys) {
			for (const { workspace } of c.members.index("byParty").get(key).values()) {
				const line = c.workspaces.get({ workspace });
				if (line !== undefined) places.set(workspace, line);
			}
		}
		offer.places = [...places.values()].map(({ pathText }) => pathText);
		for (const line of places.values()) {
			if (!this.#sees(line.workspace, who) || (line.parent !== "" && this.#sees(line.parent, who))) continue;
			const gives = this.#givesAt(line.workspace);
			offer.roots.set(line.workspace, { pathText: line.pathText, gives });
			for (const key of gives) count(offer, key);
		}
		const roots = [...offer.roots.values()];
		for (const root of roots) {
			// A root below another is walked with the subtree of the one above it.
			if (roots.some((other) => other !== root && root.pathText.startsWith(other.pathText))) continue;
			for (const { workspace } of c.workspaces.index("under").get(root.pathText).values()) {
				this.#countRows(offer, workspace, who);
			}
		}
	}

	/** Counts the named parties put in at `workspace`, when `who` sees people there (a region workspace). */
	#countRows(offer: Offer, workspace: string, who: Who): void {
		const members = this.#r.c.members.index("here").get(workspace);
		if (members.size === 0 || !this.#sees(workspace, who)) return;
		const counted = new Set<string>();
		for (const { partyKey: key } of members.values()) if (isNamedParty(key)) counted.add(key);
		if (counted.size === 0) return;
		offer.rows.set(workspace, counted);
		for (const key of counted) count(offer, key);
	}

	/**
	 * What `commit` changes of `offer`: `WHOLE` for a change of its caller's own presence (see the file's head), else
	 * the keys of the parties offered or no longer offered, counted anew.
	 */
	#change(offer: Offer, commit: OfferCommit, who: Who): Set<string> | typeof WHOLE {
		const person = offer.caller.kind === "person" ? offer.caller.person : undefined;
		for (const { before, after } of commit.persons) {
			if ((after ?? before)!.person === person && before?.owner !== after?.owner) return WHOLE;
		}
		if (offer.everything) return directoryChanged(offer, commit);
		for (const { before, after } of commit.groupMembers) if ((after ?? before)!.person === person) return WHOLE;
		for (const { before, after } of commit.members) if (offer.keys.has((after ?? before)!.partyKey)) return WHOLE;
		for (const { before, after } of commit.switches) if (offer.keys.has((after ?? before)!.itemKey)) return WHOLE;
		for (const { before, after } of commit.lines) {
			if (before === undefined) continue;
			const same =
				after !== undefined && after.showsPeople === before.showsPeople && after.pathText === before.pathText;
			if (!same && offer.places.some((at) => at.startsWith(before.pathText) || before.pathText.startsWith(at))) {
				return WHOLE;
			}
		}
		return this.#counted(offer, commit, who);
	}

	/**
	 * `commit`'s member rows counted in or out of `offer` (a put-in at a region workspace counts, a taken-out row
	 * uncounts only if it was counted), and what each root at or below a changed member or people switch gives anew.
	 */
	#counted(offer: Offer, commit: OfferCommit, who: Who): Set<string> {
		const changed = new Set<string>();
		const roots = new Set<string>();
		for (const { before, after } of commit.members) {
			const { workspace, partyKey: key } = (after ?? before)!;
			this.#rootsAt(offer, workspace, roots);
			if (!isNamedParty(key) || (before === undefined) === (after === undefined)) continue;
			if (after !== undefined) {
				if (!this.#sees(workspace, who)) continue;
				const into = offer.rows.get(workspace) ?? new Set<string>();
				offer.rows.set(workspace, into);
				if (into.has(key)) continue;
				into.add(key);
				count(offer, key, changed);
				continue;
			}
			const counted = offer.rows.get(workspace);
			if (counted?.delete(key) !== true) continue;
			if (counted.size === 0) offer.rows.delete(workspace);
			uncount(offer, key, changed);
		}
		for (const { before, after } of commit.switches) {
			const { workspace, itemKey } = (after ?? before)!;
			if (isNamedParty(itemKey)) this.#rootsAt(offer, workspace, roots);
		}
		for (const id of roots) {
			const root = offer.roots.get(id)!;
			const gives = this.#givesAt(id);
			for (const key of root.gives) if (!gives.has(key)) uncount(offer, key, changed);
			for (const key of gives) if (!root.gives.has(key)) count(offer, key, changed);
			root.gives = gives;
		}
		return changed;
	}

	/** Adds to `roots` the roots of `offer` at or below `workspace` (a change there may change what they give). */
	#rootsAt(offer: Offer, workspace: string, roots: Set<string>): void {
		if (offer.roots.size === 0) return;
		const line = this.#r.c.workspaces.get({ workspace });
		if (line === undefined) return;
		for (const [id, root] of offer.roots) if (root.pathText.startsWith(line.pathText)) roots.add(id);
	}

	/** Whether `who` sees people in `workspace` (counts there as more than a guest): a region workspace. */
	#sees(workspace: string, who: Who): boolean {
		return this.#r.rules.seesPeopleAt(workspace, who);
	}

	/** What a root gives: the named parties present at `workspace`, less those hidden there. */
	#givesAt(workspace: string): ReadonlySet<string> {
		const access = this.#r.rules.accessOf(workspace);
		if (access === GONE) return NONE;
		const gives = new Set<string>();
		for (const key of access.present) if (isNamedParty(key) && !access.hidden.has(key)) gives.add(key);
		return gives;
	}

	/** `rows`' rows computed whole: the offered parties and its workspace's own groups, labelled, searched, sorted. */
	#rowsOf(rows: OfferRows, who: Who): PickerRow[] {
		const found: PickerRow[] = [];
		const add = (key: string) => {
			const row = this.#rowOf(key, rows.source.words, who);
			if (row !== undefined) found.push(row);
		};
		for (const key of rows.offer.counts.keys()) add(key);
		const own = managedByKey({ kind: "workspace", workspace: rows.source.workspace });
		for (const { group } of this.#r.c.groups.index("ofManager").get(own).values()) {
			const key = partyKey({ kind: "group", group });
			if (!rows.offer.counts.has(key)) add(key);
		}
		return found.sort((a, b) => PickerRowOrder.compare(a, b));
	}

	/** Re-rows `keys` in `rows` (each offered or not, labelled anew), splicing them where they fall. */
	#update(rows: OfferRows, keys: ReadonlySet<string>, who: Who): void {
		const { workspace, words } = rows.source;
		const kept = rows.rows.filter(({ key }) => !keys.has(key));
		const added: PickerRow[] = [];
		for (const key of keys) {
			const offered =
				rows.offer.counts.has(key) ||
				(key.startsWith(GROUP) && managesGroup(this.#r.c, workspace, key.slice(GROUP.length)));
			const row = offered ? this.#rowOf(key, words, who) : undefined;
			if (row !== undefined) added.push(row);
		}
		if (added.length === 0 && kept.length === rows.rows.length) return;
		this.#tell(
			rows,
			merged(
				kept,
				added.sort((a, b) => PickerRowOrder.compare(a, b)),
			),
		);
	}

	/** Party `key`'s row for `who` when its label has every one of `words` starting a word of it (a gone party none). */
	#rowOf(key: string, words: readonly string[], who: Who): PickerRow | undefined {
		const party = partyOf(key);
		const label = labelOf(this.#r, party, who);
		if (label === undefined || !matches(label.sort, words)) return undefined;
		return { party, key, label: label.label, unnamed: label.unnamed, sort: label.sort };
	}

	/** Tells `rows`' observer the splices from its rows to `after`, when anything changed. */
	#tell(rows: OfferRows, after: PickerRow[]): void {
		const ops = sortedSplices(rows.rows, after, PickerRowOrder);
		if (ops.length === 0) return;
		rows.rows = after;
		try {
			rows.observer.advance({ kind: "value", value: after, ops, retired: false }, this.#context);
		} catch (error) {
			reportError("things: a picker's source failed", error, this.#context);
		}
	}
}

/** A caller's offer (see the file's head). */
class Offer {
	readonly caller: Caller;
	/** Its attached sources. */
	readonly sources = new Set<OfferRows>();
	/** Each offered party's key, with how many roots and region member rows give it. */
	counts = new Map<string, number>();
	/** Whether the caller is offered every person and group (an owner, the server). */
	everything = false;
	/** The caller's parties' keys (`partyKeysOf`): a change of their rows is a change of the caller's presence. */
	keys: ReadonlySet<string> = NONE;
	/** The path texts of where the caller's parties are put in: a line changed at, above or below one of them. */
	places: readonly string[] = [];
	/** The region's roots by id: where each is, and what it gives (its named present parties less those hidden). */
	roots = new Map<string, Root>();
	/** The named member rows counted, by region workspace: a removal uncounts only what was counted. */
	rows = new Map<string, Set<string>>();

	constructor(caller: Caller) {
		this.caller = caller;
	}
}

/** A root of an offer's region: its path text, and what it gives now. */
type Root = { readonly pathText: string; gives: ReadonlySet<string> };

/** One attached picker source: what it is, its caller's offer, its observer and the rows told last, in order. */
class OfferRows {
	readonly source: PickerSource;
	readonly offer: Offer;
	readonly observer: FollowObserver<unknown>;
	rows: readonly PickerRow[] = [];

	constructor(source: PickerSource, offer: Offer, observer: FollowObserver<unknown>) {
		this.source = source;
		this.offer = offer;
		this.observer = observer;
	}
}

/** A group's party keys start so. */
const GROUP = "group/";

/** A change of an offer's caller's own presence: the offer is computed whole. */
const WHOLE = Symbol("whole");

/** One more root or member row gives `key`; a newly offered key is noted in `changed`. */
function count(offer: Offer, key: string, changed?: Set<string>): void {
	const n = offer.counts.get(key) ?? 0;
	offer.counts.set(key, n + 1);
	if (n === 0) changed?.add(key);
}

/** One root or member row less gives `key`; a key no longer offered is noted in `changed`. */
function uncount(offer: Offer, key: string, changed: Set<string>): void {
	const n = offer.counts.get(key)!;
	if (n > 1) {
		offer.counts.set(key, n - 1);
		return;
	}
	offer.counts.delete(key);
	changed.add(key);
}

/** An everything offer's change: the persons and groups `commit` made or removed. */
function directoryChanged(offer: Offer, commit: OfferCommit): Set<string> {
	const changed = new Set<string>();
	const follow = (key: string, made: boolean) => (made ? count(offer, key, changed) : uncount(offer, key, changed));
	for (const { before, after } of commit.persons) {
		if ((before === undefined) === (after === undefined)) continue;
		follow(partyKey({ kind: "person", person: (after ?? before)!.person }), after !== undefined);
	}
	for (const { before, after } of commit.groups) {
		if ((before === undefined) === (after === undefined)) continue;
		follow(partyKey({ kind: "group", group: (after ?? before)!.group }), after !== undefined);
	}
	return changed;
}

/**
 * The parties whose row `commit` may change besides their count: a person or group made, renamed or removed (a group
 * also as a workspace's own, offered there for a put-in); a session (its agent's label) made, renamed or removed (an
 * agent of a removed session has no row, though rows put it in until they go).
 */
function labelsChanged(commit: OfferCommit): Set<string> {
	const keys = new Set<string>();
	const renamed = (before: { name: string } | undefined, after: { name: string } | undefined) =>
		before === undefined || after === undefined || before.name !== after.name;
	for (const { before, after } of commit.persons) {
		if (renamed(before, after)) keys.add(partyKey({ kind: "person", person: (after ?? before)!.person }));
	}
	for (const { before, after } of commit.groups) {
		if (renamed(before, after)) keys.add(partyKey({ kind: "group", group: (after ?? before)!.group }));
	}
	for (const { before, after } of commit.lines) {
		if (renamed(before, after)) keys.add(partyKey({ kind: "agent", session: (after ?? before)!.workspace }));
	}
	return keys;
}

/** Two arrays in the picker's order merged into one. */
function merged(a: readonly PickerRow[], b: readonly PickerRow[]): PickerRow[] {
	const out: PickerRow[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) out.push(PickerRowOrder.compare(a[i]!, b[j]!) <= 0 ? a[i++]! : b[j++]!);
	while (i < a.length) out.push(a[i++]!);
	while (j < b.length) out.push(b[j++]!);
	return out;
}
