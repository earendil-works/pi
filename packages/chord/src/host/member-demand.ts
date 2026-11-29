// What an object's holders demand of its followed members (ERNDL-1242, design §11 "Followed members and demand"): per
// member of its current version, how many holders follow it (a reference whose member source something follows, a
// hold whose consumer follows it), and the members a holder of an older version has plain while the current version
// has them followed (that version's promise: the member has a value for as long as the holder holds it). Whichever
// attempt the object runs, an activating successor included, follows a member exactly while its count is above 0, so a
// restart keeps what its holders follow (and only that) until they moved; and a holder of such an older version is
// hydrated only once those members have their first outcome.

import type { Contract } from "../contracts/index.ts";
import { contractData, currentVersion, type VersionData } from "../contracts/internal.ts";
import { NO_ITEMS } from "../lists.ts";
import { type Dependent, type DeriveSource, Source } from "../state/internal.ts";
import type { Holder } from "./object.ts";

/** The object whose demand it counts. */
export interface DemandOwner {
	/** Its current contract (a reload replaces it). */
	readonly contract: Contract;
	/** The attempt it runs now (activating or live): it follows what is demanded. */
	readonly demanding: MemberDemander | undefined;
	/** Its holders, told when a member they wait for got its first outcome. */
	holdersMoved(): void;
}

/** An attempt as demand reaches it: it follows a member's source while its count is above 0. */
export interface MemberDemander {
	demand(member: string, followed: boolean): void;
}

/** The instance a holder hydrates from: its served contract and its members. */
export interface DemandInstance {
	readonly served: { readonly contract: Contract };
	readonly stateMembers: ReadonlyMap<string, DeriveSource>;
}

/**
 * The holders' demand of one object's followed members: made by the first holder that follows one or holds it at a
 * version that has one of them plain; objects without followed members never make one.
 */
export class MemberDemand implements Dependent {
	readonly #owner: DemandOwner;
	/** How many holders demand each member, explicitly or implied; a member at 0 is not listed. */
	readonly #counts = new Map<string, number>();
	/** The members each holder of an older version demands implicitly, as last counted. */
	readonly #implied = new Map<Holder, readonly string[]>();
	/**
	 * The members a holder waits for the first outcome of (`hydratedFor`): it is their dependent until it comes, which
	 * follows nothing (their demand is the implied holders' alone, and goes with them).
	 */
	#waits: Set<Source> | undefined;

	constructor(owner: DemandOwner) {
		this.#owner = owner;
	}

	/** The members demanded now, each once: an attempt follows them at its member check. */
	get members(): Iterable<string> {
		return this.#counts.keys();
	}

	/** A holder follows member `member` now (`followed`), or no longer. */
	followed(member: string, followed: boolean): void {
		const count = (this.#counts.get(member) ?? 0) + (followed ? 1 : -1);
		if (count === 0) this.#counts.delete(member);
		else this.#counts.set(member, count);
		if (count === 0 || (count === 1 && followed)) this.#owner.demanding?.demand(member, followed);
	}

	/** `holder` holds the object now: what it follows and what its version implies are counted. */
	held(holder: Holder): void {
		for (const member of holder.followedMembers()) this.followed(member, true);
		this.#countImplied(holder, impliedMembers(this.#owner.contract, holder.contract.version));
	}

	/** `holder` holds it no more: what it was counted for goes. */
	released(holder: Holder): void {
		for (const member of holder.followedMembers()) this.followed(member, false);
		this.#countImplied(holder, NO_ITEMS);
	}

	/** The object's contract changed (a reload): each holder's implied members are counted anew, against it. */
	reloaded(holders: Iterable<Holder>): void {
		for (const holder of holders) {
			this.#countImplied(holder, impliedMembers(this.#owner.contract, holder.contract.version));
		}
	}

	/**
	 * Whether a holder of `version` finds every member its version has plain on `instance` with a value or a failure:
	 * a member still without one (its reader runs now for the holder's demand) is waited for, and the holders are told
	 * when it has one.
	 */
	hydratedFor(version: number, instance: DemandInstance): boolean {
		let hydrated = true;
		for (const member of impliedMembers(instance.served.contract, version)) {
			const source = instance.stateMembers.get(member);
			if (!(source instanceof Source) || source.start().kind !== "none") continue;
			hydrated = false;
			this.#waits ??= new Set();
			if (this.#waits.has(source)) continue;
			this.#waits.add(source);
			source.dependents.add(this);
		}
		return hydrated;
	}

	/**
	 * A member waited for changed (its first outcome, or it ended or paused), inside its batch: the holders check again
	 * once the batch ended.
	 */
	invalidate(): void {
		this.#endWaits();
		queueMicrotask(() => this.#owner.holdersMoved());
	}

	sourceRetired(): void {}

	/** Stops waiting for every member: one change has the holders check again, and nobody implied waits any more. */
	#endWaits(): void {
		const waits = this.#waits;
		if (waits === undefined) return;
		this.#waits = undefined;
		for (const source of waits) source.dependents.delete(this);
	}

	/** Counts `members` as what `holder` demands implicitly now, instead of what it was counted for before. */
	#countImplied(holder: Holder, members: readonly string[]): void {
		const before = this.#implied.get(holder) ?? NO_ITEMS;
		if (before === NO_ITEMS && members === NO_ITEMS) return;
		for (const member of members) this.followed(member, true);
		for (const member of before) this.followed(member, false);
		if (members === NO_ITEMS) this.#implied.delete(holder);
		else this.#implied.set(holder, members);
		// The last holder that waited left (a getter cancelled): nothing waits for a first outcome any more.
		if (this.#implied.size === 0) this.#endWaits();
	}
}

/**
 * The followed members of `contract`'s current version that version `version` has plain (§27: becoming followed is an
 * edit; such a holder keeps them demanded): none for the current version itself, or without followed members.
 */
export function impliedMembers(contract: Contract, version: number): readonly string[] {
	const current = currentVersion(contract);
	if (current.followed.size === 0 || version === current.version) return NO_ITEMS;
	// A version a reload dropped: its holder leaves unfit when the next attempt goes live, and implies nothing.
	const at = contractData(contract).versions.find((data) => data.version === version);
	return at === undefined ? NO_ITEMS : plainIn(at, current.followed);
}

/** The members of `followed` that `version` has as plain state members. */
function plainIn(version: VersionData, followed: ReadonlySet<string>): readonly string[] {
	let plain: string[] | undefined;
	for (const member of followed) {
		if (!version.members.state.has(member) || version.followed.has(member)) continue;
		plain ??= [];
		plain.push(member);
	}
	return plain ?? NO_ITEMS;
}
