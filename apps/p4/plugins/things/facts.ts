// The thing facts map (decision 176): the facts about a thing that decide no access but an answer carries (its name,
// its family member and that member's declaration), one entry per thing a loaded workspace links, shared by every
// workspace that links it (not a copy per link). Loaded with the link rows (joined with `ThingColumns`: no read of its
// own), counted by the loaded workspaces that link the thing, gone with the last of them. Patched by key (the patch
// rule): a rename is one keyed read and a new entry object; access facts are never patched. A thing's link count is
// no answer's (ERNDL-1248's lists read it from their own sources), so it is not here.

/**
 * What the index knows of a thing beyond access: its name (every reference's), family member and the member's
 * declaration its config was written under (version and fingerprint: what a family's admission reads, target §7).
 */
export type ThingFacts = {
	readonly name: string;
	readonly familyMember: string;
	readonly memberVersion: number;
	readonly memberFingerprint: string;
};

/**
 * One shared entry, one object per thing: its facts, and how many loaded workspaces link the thing (counted in place).
 * Facts that change make a new entry, so a reader keeping one keeps what it read.
 */
type Entry = ThingFacts & { holders: number };

/** The thing facts map of one access index. */
export class FactsMap {
	readonly #entries = new Map<string, Entry>();

	/** The facts of `thing`, if a loaded workspace links it. */
	get(thing: string): ThingFacts | undefined {
		return this.#entries.get(thing);
	}

	/** How many things it holds facts of. */
	get size(): number {
		return this.#entries.size;
	}

	/**
	 * One more loaded workspace links each thing of `read` (its link rows' facts, as just read): the entry is counted,
	 * and takes the read's facts when they differ (the disk is newer than a patch could have made them). Answers the
	 * things whose facts changed.
	 */
	adopt(read: ReadonlyMap<string, ThingFacts>): ReadonlySet<string> {
		let changed: Set<string> | undefined;
		for (const [thing, facts] of read) {
			const entry = this.#entries.get(thing);
			if (entry === undefined) {
				this.#entries.set(thing, entryOf(facts, 1));
				continue;
			}
			if (sameFacts(entry, facts)) entry.holders++;
			else {
				this.#entries.set(thing, entryOf(facts, entry.holders + 1));
				changed ??= new Set();
				changed.add(thing);
			}
		}
		return changed ?? NONE;
	}

	/** One loaded workspace less links each of `things` (it was forgotten, or read again): an entry goes with its last. */
	release(things: Iterable<string>): void {
		for (const thing of things) {
			const entry = this.#entries.get(thing)!;
			if (--entry.holders === 0) this.#entries.delete(thing);
		}
	}

	/**
	 * `thing`'s facts as one keyed read found them (`undefined`: the thing is gone, a later re-read drops its links):
	 * a new entry object when they differ; answers whether they did. A thing no loaded workspace links is not kept.
	 */
	patch(thing: string, facts: ThingFacts | undefined): boolean {
		const entry = this.#entries.get(thing);
		if (entry === undefined || facts === undefined || sameFacts(entry, facts)) return false;
		this.#entries.set(thing, entryOf(facts, entry.holders));
		return true;
	}

	/** Forgets every entry (the index starts over). */
	clear(): void {
		this.#entries.clear();
	}
}

/** No thing (a read that changed no answered fact allocates nothing). */
const NONE: ReadonlySet<string> = new Set();

/** An entry of `facts` that `holders` loaded workspaces link. */
function entryOf({ name, familyMember, memberVersion, memberFingerprint }: ThingFacts, holders: number): Entry {
	return { name, familyMember, memberVersion, memberFingerprint, holders };
}

/** Whether two facts say the same: field by field. */
function sameFacts(a: ThingFacts, b: ThingFacts): boolean {
	return (
		a.name === b.name &&
		a.familyMember === b.familyMember &&
		a.memberVersion === b.memberVersion &&
		a.memberFingerprint === b.memberFingerprint
	);
}
