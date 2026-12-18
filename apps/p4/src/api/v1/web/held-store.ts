// The page's reference store (target §5, §18): one reference per contract and params for the whole page, users counted.
// An unused reference lingers, still following, so Back, Forward and a switch of tabs or screens reopen what was shown
// with no message; at most `HELD_LINGER_CAP` linger after each synchronous burst (the oldest unused released first). A
// contract declared `linger: false` (`linger.ts`: holding it counts, as a session's presence) lingers not at all, nor
// counts toward the cap: given back at the turn's end. References in use never count toward the cap and are never
// released; a call out on one counts as a user until it settles, so no linger or cap cancels it. A refused hold is
// shared by the readers that come while one reads it, attempted anew once none does. A plugin apply (the host's reload
// state moving, Chord's `reloadState`) releases every lingering reference, and one taken last before or during the
// apply is given back at the turn's end, not lingered: a retired generation's contract leaves with it. Browser only
// (base).

import { reloadState } from "@earendil-works/chord";
import {
	BACKGROUND_CONTEXT,
	type Contract,
	type FollowedName,
	followMembers,
	type Host,
	isChordError,
	type ParamsOf,
	type Principal,
	type Reference,
	type RefState,
	withAbortSignal,
} from "../index.ts";
import { lingers } from "../shared/linger.ts";

/** How long a reference no component uses stays held. */
export const HELD_LINGER_MS = 30_000;

/**
 * At most this many references no component uses linger after each synchronous burst: one queued microtask releases
 * the oldest still unused first. Kept once per burst, not per give, so a burst that gives references back and takes
 * them again (StrictMode's replayed mount, a list swapped in one commit) takes them from the linger. A session's screen
 * alone gives back a few dozen (its conversation, agent thing, model choice, panes, a provider's models each, a card's
 * thing each): room for the screens of several sessions left within the linger, so a switch back among them sends
 * nothing.
 */
export const HELD_LINGER_CAP = 256;

/** Followed members of `C` by name: what a take follows. */
export type Follow<C extends Contract> = readonly FollowedName<C>[];

/**
 * What a component took: the reference and the call that gives it back, or the host's refusal to hold it, shared by
 * every reader while one reads it (`fresh`: this take made it, the hold attempted now) and given back as a reference
 * is.
 */
export type Taken<C extends Contract> =
	| { readonly kind: "held"; readonly ref: Reference<C>; readonly give: () => void }
	| { readonly kind: "refused"; readonly error: unknown; readonly fresh: boolean; readonly give: () => void };

/** How long references linger and how many at most. */
export type HeldOptions = { readonly lingerMs: number; readonly cap: number };

/** A page host's plugin applies as the store reads them (Chord's `reloadState`): where they stand, and each move. */
export type Reloads = ReturnType<typeof reloadState>;

/**
 * One page host's held references: an entry per contract and params key, its users counted; one Set of lingering
 * entries in the order they started lingering, so the oldest is the first. An entry follows the union of the followed
 * members its takes named, in one lease (`followMembers`) taken anew over the union when a take names more, until the
 * entry is released: a face of the object that names none (a Settings part beside a list view) lets go of nothing.
 *
 * Its host's plugin applies (`reloads`) end the linger: each move of their revision (an apply starting, ending)
 * releases every lingering reference, and a reference whose last take came before the latest apply ended (taken
 * before it or during it) is given back at the turn's end when its last user leaves (a reader's give or a call's,
 * however late), unless a reader takes it again in that turn (StrictMode's replayed mount). An apply retires plugin
 * generations, and each generation's contracts are its own objects that the entries are filed under: a lingering one
 * would keep a retired generation's code. References in use stay with their users: no call or lease is cancelled. A
 * take after the apply ended counts as a reader's, also one by old UI still shown then (a restarted object's old
 * attempt contributes until its successor is live): that reference lingers as any, the generation kept at most as long.
 */
export class HeldStore {
	readonly #host: HoldingHost;
	readonly #reloads: Reloads;
	readonly #options: HeldOptions;
	readonly #entries = new Map<Contract, Map<string, Entry>>();
	readonly #lingering = new Set<Entry>();
	/**
	 * Each filed entry by its reference, for `keep` (one reference is one entry's); an entry filed no more leaves it.
	 */
	readonly #byRef = new WeakMap<object, Entry>();
	/** Whether a turn's end is to keep the cap (see `HELD_LINGER_CAP`): one queued per burst. */
	#capQueued = false;
	/**
	 * The refusals readers share, by contract and key, each with its readers counted: kept only while one reads it, so
	 * nothing negative is cached and a reader arriving after the last one left attempts the hold anew.
	 */
	readonly #refusals = new Map<Contract, Map<string, Refusal>>();
	/**
	 * Whether each reference last settled live, by its every state in order (a state watch sees each step): `true` at
	 * live, `false` at a failure or its end, kept while it loads. A reference loading after it was live reconnects.
	 */
	readonly #wasLive = new WeakMap<HeldRef, boolean>();

	constructor(host: HoldingHost, reloads: Reloads, options: HeldOptions) {
		this.#host = host;
		this.#reloads = reloads;
		this.#options = options;
		// For the store's life, which is its host's: the page state that calls it is the host's too.
		reloads.subscribe(() => this.drain());
	}

	/** The reference held for `Type` and `key`, if any, without taking it. */
	peek<C extends Contract>(Type: C, key: string): Reference<C> | undefined {
		// Entries are filed under their own contract.
		return this.#entries.get(Type)?.get(key)?.ref as Reference<C> | undefined;
	}

	/**
	 * Takes `Type(params)`: the held reference (held now if there is none, or the one held ended) with one more user,
	 * following what `follow` names until the reference is released (a new one holds with it: its first answer carries
	 * them; a held one adds what it lacks); `give` takes the user back, once. A hold the host refuses (it throws: params
	 * its schema refuses) is a refusal, shared by the readers that come while it has one, attempted anew once none reads
	 * it; a follow naming no followed member is refused for this taker alone.
	 */
	take<C extends Contract>(Type: C, params: ParamsOf<C>, key: string, follow?: Follow<C>): Taken<C> {
		const standing = this.#refusals.get(Type)?.get(key);
		if (standing !== undefined) return this.#refused(standing, false);
		let entry = this.#entries.get(Type)?.get(key);
		if (entry !== undefined && entry.ref.state.value.kind === "ended") {
			// Ended before its follow told the store (that runs a tick later): it stays with its users, a new one is held.
			this.#forget(entry);
			entry = undefined;
		}
		if (entry === undefined) {
			let ref: Reference<C>;
			try {
				// The follow set travels in the hold: the reference is live only with those members.
				ref = this.#host.hold(Type, params, BACKGROUND_CONTEXT, follow === undefined ? undefined : { follow });
			} catch (error) {
				// A follow set naming no followed member is this taker's own mistake, not the object's: refused for it
				// alone.
				if (namesNoFollowedMember(error)) return refusedAlone(error);
				const refusal: Refusal = { Type, key, error, readers: 0 };
				const byKey = this.#refusals.get(Type) ?? new Map<string, Refusal>();
				byKey.set(key, refusal);
				this.#refusals.set(Type, byKey);
				return this.#refused(refusal, true);
			}
			entry = {
				Type,
				key,
				ref,
				users: 0,
				timer: undefined,
				followed: follow === undefined ? undefined : new Set(follow),
				lease: undefined,
				stop: new AbortController(),
				takenAt: this.#reloads.read().revision,
			};
			const byKey = this.#entries.get(Type) ?? new Map<string, Entry>();
			byKey.set(key, entry);
			this.#entries.set(Type, byKey);
			this.#byRef.set(ref, entry);
			this.#follow(entry);
		} else {
			if (follow !== undefined) {
				try {
					this.#followAlso(entry, follow);
				} catch (error) {
					// Only a name that is no followed member refuses (the entry is live): this taker alone, the entry
					// untouched.
					return refusedAlone(error);
				}
			}
			// A reader of the code running now took it (a call's `keep` doesn't: a retired generation's late call may).
			entry.takenAt = this.#reloads.read().revision;
		}
		// The entry was made for `Type`.
		return { kind: "held", ref: entry.ref as Reference<C>, give: this.#used(entry) };
	}

	/**
	 * Keeps `ref`'s entry while a call is out on it (`useAction`'s): one more user, so neither the linger nor the
	 * cap nor a plugin apply releases it; the answer gives the user back, once (with none left, it lingers as any
	 * reference just left, unless no reader took it since the latest apply ended: then it goes at the turn's end). A
	 * reference filed here no more (released, ended) or never (another host's) keeps nothing.
	 */
	keep(ref: object): () => void {
		const entry = this.#byRef.get(ref);
		if (entry === undefined || entry.ref.state.value.kind === "ended") return NOTHING_TO_GIVE;
		return this.#used(entry);
	}

	/** `entry` with one more user; the answer takes the user back, once. */
	#used(entry: Entry): () => void {
		this.#use(entry);
		let given = false;
		return () => {
			if (given) return;
			given = true;
			this.#unuse(entry);
		};
	}

	/** `refusal` with one more reader, its give taking the reader back, once; the last one's give forgets it. */
	#refused(refusal: Refusal, fresh: boolean): Extract<Taken<Contract>, { kind: "refused" }> {
		refusal.readers += 1;
		let given = false;
		return {
			kind: "refused",
			error: refusal.error,
			fresh,
			give: () => {
				if (given) return;
				given = true;
				refusal.readers -= 1;
				if (refusal.readers > 0) return;
				const byKey = this.#refusals.get(refusal.Type);
				byKey?.delete(refusal.key);
				if (byKey?.size === 0) this.#refusals.delete(refusal.Type);
			},
		};
	}

	/** Whether `ref`, loading now, last settled live (a link drop, a rebind): its holds show their last snapshot. */
	wasLive(ref: HeldRef): boolean {
		return this.#wasLive.get(ref) === true;
	}

	/** How many references linger now (no component uses them). */
	get lingering(): number {
		return this.#lingering.size;
	}

	/**
	 * Releases every lingering reference now, its linger's timer with it: the page they would come back to is gone (a
	 * page stand-in closing, `/v1/testing/page`) or its plugins were applied (each move of the host's reloads).
	 * References in use stay with their users.
	 */
	drain(): void {
		// Rechecked per entry: a release may run code that takes another lingering one again (an object's abort handler).
		for (const entry of [...this.#lingering]) if (this.#lingering.has(entry)) this.#release(entry);
	}

	/**
	 * `entry` follows `follow` too, its reference held with a smaller set: when it names a member the entry doesn't
	 * follow yet, one lease over the union is taken, then the one before it ends (in that order: nothing is let go in
	 * between). A name that is no followed member throws, nothing changed.
	 */
	#followAlso(entry: Entry, follow: Follow<Contract>): void {
		const followed = entry.followed;
		if (followed !== undefined && follow.every((member) => followed.has(member))) return;
		const union = new Set(followed);
		for (const member of follow) union.add(member);
		const lease = followMembers(entry.ref, [...union]);
		entry.lease?.();
		entry.lease = lease;
		entry.followed = union;
	}

	/** `entry` gains a user: it lingers no more. */
	#use(entry: Entry): void {
		entry.users += 1;
		if (entry.timer === undefined) return;
		clearTimeout(entry.timer);
		entry.timer = undefined;
		this.#lingering.delete(entry);
	}

	/**
	 * Follows `entry`'s state: once it ended (revoked, its host closing), the entry leaves at once, so nothing peeks an
	 * ended reference and the next take holds anew; a lingering one is released, one in use stays with its users.
	 */
	#follow(entry: Entry): void {
		const settled = (state: RefState) => {
			if (state.kind === "live") this.#wasLive.set(entry.ref, true);
			else if (state.kind !== "loading") this.#wasLive.set(entry.ref, false);
		};
		const ended = () => {
			if (this.#current(entry) !== entry) return;
			if (entry.users === 0) this.#release(entry);
			else this.#forget(entry);
		};
		void entry.ref.state
			.watch(withAbortSignal(entry.stop.signal, BACKGROUND_CONTEXT))
			.then((handle) => {
				settled(handle.value);
				if (handle.value.kind === "ended") ended();
				// A reference's state watch ends with the reference (released, its host closed): it ended too. The
				// store's own stop (the entry forgotten) finds it filed no more. Followed before `start`, which throws
				// when the watch stopped in between (a host closed before this ran): its end still files the entry out.
				void handle.closed.then(ended);
				handle.start(async (call) => {
					if (call.kind !== "value") return;
					settled(call.value);
					if (call.value.kind === "ended") ended();
				});
			})
			// The watch ends with the entry (its signal aborted): nothing to follow then.
			.catch(() => {});
	}

	/**
	 * `entry` loses a user; with none left it lingers, still following what its takes named (the cap kept at the turn's
	 * end: `#keepCap`), goes at the turn's end when it doesn't linger (`linger: false`, or last taken before the latest
	 * apply ended), or goes at once (its follows with its release) when it ended.
	 */
	#unuse(entry: Entry): void {
		entry.users -= 1;
		if (entry.users > 0) return;
		if (entry.ref.state.value.kind === "ended" || this.#current(entry) !== entry) {
			this.#release(entry);
			return;
		}
		// A contract whose holding counts (`linger: false`), or a reference no reader took since the latest apply ended
		// (its contract may be a retired generation's): given back at the turn's end unless a reader took it again
		// meanwhile (StrictMode's replayed mount, a remount in the same commit).
		if (!lingers(entry.Type) || !this.#takenSinceApply(entry)) {
			queueMicrotask(() => {
				// Taken and given back again meanwhile by a reader since the apply, it lingers: that linger is its own.
				if (entry.users === 0 && !this.#lingering.has(entry) && this.#current(entry) === entry)
					this.#release(entry);
			});
			return;
		}
		entry.timer = setTimeout(() => this.#release(entry), this.#options.lingerMs);
		this.#lingering.add(entry);
		if (this.#lingering.size <= this.#options.cap || this.#capQueued) return;
		this.#capQueued = true;
		queueMicrotask(() => this.#keepCap());
	}

	/** Whether a reader took `entry` last after the latest plugin apply ended (none under way now). */
	#takenSinceApply(entry: Entry): boolean {
		const reloads = this.#reloads.read();
		return !reloads.applying && entry.takenAt === reloads.revision;
	}

	/** At a turn's end: the oldest lingering references released until at most the cap's worth linger. */
	#keepCap(): void {
		this.#capQueued = false;
		for (const oldest of this.#lingering) {
			if (this.#lingering.size <= this.#options.cap) return;
			this.#release(oldest);
		}
	}

	/** The entry filed under `entry`'s contract and key now (another one once `entry` ended and was replaced). */
	#current(entry: Entry): Entry | undefined {
		return this.#entries.get(entry.Type)?.get(entry.key);
	}

	/** Releases `entry`'s reference and files it no more. */
	#release(entry: Entry): void {
		this.#forget(entry);
		entry.ref.release();
	}

	/**
	 * Files `entry` no more (its reference is left to its users) and stops following it. Its lease goes uncalled: it is
	 * forgotten only when its reference ended or is released next, which ends the lease's follows (ending them first
	 * would tell the provider in vain); a reference left to its users after it ended follows nothing.
	 */
	#forget(entry: Entry): void {
		entry.stop.abort();
		if (entry.timer !== undefined) clearTimeout(entry.timer);
		entry.timer = undefined;
		entry.lease = undefined;
		this.#lingering.delete(entry);
		this.#byRef.delete(entry.ref);
		const byKey = this.#entries.get(entry.Type);
		if (byKey?.get(entry.key) !== entry) return;
		byKey.delete(entry.key);
		if (byKey.size === 0) this.#entries.delete(entry.Type);
	}
}

/** A refusal for one taker alone (its follow set's): shared with no other reader, nothing to give back. */
function refusedAlone(error: unknown): Extract<Taken<Contract>, { kind: "refused" }> {
	return { kind: "refused", error, fresh: true, give: NOTHING_TO_GIVE };
}

const NOTHING_TO_GIVE = (): void => {};

/** Whether `error` is the host's refusal of a follow set naming no followed member (Chord's `invalid/member`). */
function namesNoFollowedMember(error: unknown): boolean {
	return isChordError(error) && error.code === "invalid" && error.reason === "member";
}

/** What the store needs of a host: holding a reference. */
export type HoldingHost = Pick<Host, "hold">;

/**
 * One held reference: what it holds, how many components use it, the linger's timer while none does, and the followed
 * members its takes named (their union) with the end of the lease following them.
 */
type Entry = {
	readonly Type: Contract;
	readonly key: string;
	readonly ref: HeldRef;
	users: number;
	timer: ReturnType<typeof setTimeout> | undefined;
	followed: ReadonlySet<string> | undefined;
	lease: (() => void) | undefined;
	/** Stops following its state once it is filed no more. */
	readonly stop: AbortController;
	/** The host's reloads' revision at its latest take by a reader: it lingers only when no apply moved them since. */
	takenAt: number;
};

/** What the store uses of a reference of any contract: its state (followed), and its release. */
export type HeldRef = Pick<Reference<Contract>, "state" | "release">;

/** A refusal readers share: what was refused, why, and how many read it now. */
type Refusal = { readonly Type: Contract; readonly key: string; readonly error: unknown; readers: number };

/** Each page host's store, gone with its host. */
const stores = new WeakMap<object, HeldStore>();

/** `host`'s store, made at its first use, its linger ended by the host's plugin applies (`reloadState(host)`). */
export function heldStoreOf<P extends Principal>(host: Host<P>): HeldStore {
	let store = stores.get(host);
	if (store === undefined) {
		store = new HeldStore(host, reloadState(host), { lingerMs: HELD_LINGER_MS, cap: HELD_LINGER_CAP });
		stores.set(host, store);
	}
	return store;
}

/** A Map key for flat params (Chord's params are flat values): their entries sorted by name, as JSON. */
export function paramsKey(params: object): string {
	return JSON.stringify(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
