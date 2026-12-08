// Admission (slice 14 §2): the decision made about a caller before anything is built or started. A remote type's
// provider declares it with `admit`, run first in every attempt: it reads data about the caller (references with keyed
// pins, registries, derives, live queries) and returns a watchable of `allow(value)` or `deny(reason)`; the factory is
// handed the value, whose `granted` names the ticks the caller gets (D149: with the ticks and members they give). A route asks
// the same way before it resolves or forwards a hold. This file has the app's types and one `Decision`: what one
// `admit` declared, what it says now, and the watch its owner follows it with. What follows from a decision is its
// owner's: an attempt parks, goes on or is sealed (`attempt.ts`, `object.ts`), a route holds back, forwards or releases
// (`route-admission.ts`).

import type { Context } from "../context/index.ts";
import type { AllowedOf, Contract, NamedQuery, ParamsOf } from "../contracts/index.ts";
import { isMessageData, NO_GRANTS, type VersionData } from "../contracts/internal.ts";
import { ChordError, forbidden, type MessageData, type Principal } from "../data/index.ts";
import { asChordError, checkParams, sameJson, stackless, waitingFor } from "../data/internal.ts";
import type { JsonValue } from "../json.ts";
import { appended, NO_ITEMS } from "../lists.ts";
import type { Registry, RegistryValue } from "../registries/index.ts";
import type { RegistryWaiter } from "../registries/internal.ts";
import { type Dependent, Derive, type DeriveSource, Source } from "../state/internal.ts";
import { chordMetrics } from "../telemetry.ts";
import type { NativeWatchable, Watchable } from "../watch.ts";
import type { Self } from "./attempt.ts";
import type { Caller } from "./ctx.ts";
import {
	type Blocked,
	type Check,
	checkDependencies,
	type Dependency,
	type Parking,
	parkedCause,
	pinKeys,
	waitingOn,
} from "./dependencies.ts";
import type { AnyHost } from "./host.ts";
import { getsFollowed } from "./member-reads.ts";
import { attachDerives } from "./members.ts";
import type { ChordObject, Served } from "./object.ts";
import type { Reader } from "./query-reader.ts";
import { openReaders, readerSite, rowsReader } from "./read-declarations.ts";
import { LOADING } from "./ref-state.ts";
import { type Binding, type CheckedParams, type Reference, resolveWatchable } from "./reference.ts";

/**
 * An admission's decision: the value the factory is handed about the caller, or a denial with its reason (English, for
 * logs) and the message the person sees (as data, slice 15 §2).
 */
export type Admission<T> =
	| { readonly kind: "allow"; readonly value: T }
	| { readonly kind: "deny"; readonly reason: string; readonly message?: MessageData };

/**
 * What `admit` declares with, valid only while it runs: references (`at(key)` on their keyed members), registries,
 * derives and live queries. An admission decides and owns nothing: no documents, natives, routines or jobs.
 */
export type AdmitSelf = Pick<Self, "get" | "registry" | "derive" | "liveQuery">;

/**
 * A remote type's admission (`host.serve(Type, factory, { admit })`): synchronous and declarative, run first in every
 * attempt. Its attempt parks until what it declared is live and hydrated, then reads the decision and follows it: an
 * equal value changes nothing, another one rebuilds the object, a denial shows `failed { denied }`.
 */
export type Admit<C extends Contract, P extends Principal = Principal> = (
	params: ParamsOf<C>,
	principal: P,
	self: AdmitSelf,
) => Watchable<Admission<AllowedOf<C>>>;

/**
 * An allow as a decision keeps it: the same object for as long as the value stays equal (as canonical JSON, `granted`
 * as a set of names). `value` is what the factory is handed (`granted` as a set), `granted` the names.
 */
export type Allowed = {
	readonly kind: "allow";
	readonly value: JsonValue | AdmittedValue;
	readonly granted: ReadonlySet<string>;
};

/** An object's admitted value as its factory gets it: the admitted data, and `granted` as a set. */
export type AdmittedValue = { readonly [field: string]: unknown; readonly granted: ReadonlySet<string> };

/** A denial as a decision keeps it: the same object, and the same error, for as long as the reason stays. */
export type Denied = { readonly kind: "deny"; readonly error: ChordError };

/**
 * What a decision says at one check: allowed with a value, denied, not decided (parked on what it reads: `loading`, or
 * `failed { waiting }` on a source that failed or a decision that cannot be read), or broken (a cycle, an ended
 * source, a value that is no decision).
 */
export type Verdict = Allowed | Denied | Exclude<Parking, { readonly kind: "ready" }>;

/** Who a decision is made for and what it tells. */
export type DecisionOwner = {
	readonly host: AnyHost;
	/** What it decides about, in errors and reports: an object's label, or a route's address. */
	readonly label: string;
	/** Whom its references act as: a remote object's principal, the host for a route. */
	readonly caller: Caller;
	/** The object whose attempt it admits (its references' dependent: cycles, the start barrier); none for a route. */
	readonly dependent: ChordObject | undefined;
	/**
	 * An object's: its contract's current version, whose ticks an allowed value's `granted` names (D149); none for a
	 * route, whose value is passed on as it is.
	 */
	readonly version: VersionData | undefined;
	/** Something it reads changed (a source's state, the decision's value, in that change's batch): check it again. */
	moved(): void;
};

/**
 * Allows the caller: `value` is what the factory is handed about it, plain JSON: the ticks in `granted` (D149: the
 * factory gets them with the ticks they give and the members those give) and the data the contract's `admission`
 * schema describes (never validated). Small and rarely changing (a role): another value rebuilds the caller's object. Plain data, immutable
 * once returned: Chord keeps the value itself (no copy) and compares a later one with it, so a value changed in place
 * and returned again is the decision it was.
 */
export function allow<const T extends JsonValue>(value: T): Admission<T> {
	return { kind: "allow", value };
}

/**
 * Denies the caller. `reason` is English, for logs: the message of its `forbidden` error. `message` is what the person
 * sees, as data their client renders in their language (slice 15 §2): it travels in the error's `details.message`.
 */
export function deny(reason: string, message?: MessageData): Admission<never> {
	return message === undefined ? { kind: "deny", reason } : { kind: "deny", reason, message };
}

/** A reference a decision declared, bound when `admit` returned. */
type Declared = { readonly binding: Binding; readonly contract: Contract; readonly params: CheckedParams };

/** No state members: a decision's derives are exposed by none. */
const NO_MEMBERS: ReadonlyMap<string, DeriveSource> = new Map();

/** A decision without live queries follows none: the shared wake, never told. */
const NO_WAKE: Dependent = { invalidate: () => {}, sourceRetired: () => {} };

/**
 * One decision: the `self` its `admit` declares with, the requests it made (held until `release`), and what it says.
 * `settle` brings it to a verdict (its pinned keys loaded, its live queries opened); `now` reads it again, in the
 * flush of the batch that changed it. A source that only loads keeps the last decision; one that failed or ended, and
 * a decision that throws when read, do not (fail closed: slice 14 §2.2).
 */
export class Decision implements AdmitSelf, Dependent, RegistryWaiter {
	readonly #owner: DecisionOwner;
	/** The context `admit` declares under, while it runs (its params are checked with it). */
	#declaring: Context | undefined;
	#references: readonly Declared[] = NO_ITEMS;
	#dependencies: readonly Dependency[] = NO_ITEMS;
	#derives: readonly Derive[] = NO_ITEMS;
	#readers: readonly Reader[] = NO_ITEMS;
	/** Ends its follows of its references' states (`#unfollow`). */
	#unfollows: readonly (() => void)[] = NO_ITEMS;
	/** The signal whose abort ends those follows, while it listens to it (`#followUntilAborted`). */
	#ending: AbortSignal | undefined;
	/** Ends its reads of its registries: `release`. */
	#releases: readonly (() => void)[] = NO_ITEMS;
	/** The watchable `admit` returned, as Chord follows it. */
	#source: DeriveSource | undefined;
	/** The last allow or denial it read, with what it was read from (`Decided`). */
	#decided: Decided | undefined;
	/** Whether a change of its source waits for the current batch's flush: one check per batch. */
	#flushing = false;
	/** Follows a live query it waits on: its next adoption checks again. Made by the first settle with live queries. */
	#readerWake: Dependent | undefined;
	#released = false;

	constructor(owner: DecisionOwner) {
		this.#owner = owner;
	}

	/** Its requests in declaration order: what its owner parks on; none once released. */
	get dependencies(): readonly Dependency[] {
		return this.#dependencies;
	}

	get<C extends Contract>(Type: C, params: ParamsOf<C>): Reference<C> {
		const { host, dependent, caller } = this.#owner;
		const checked = checkParams(Type, params, this.#assertDeclaring("get"));
		const binding = host.reference(Type, dependent, caller, {});
		this.#references = appended(this.#references, { binding, contract: Type, params: checked });
		this.#dependencies = appended(this.#dependencies, { kind: "reference", binding });
		// The binding was built from `Type`'s members.
		return binding.reference as Reference<C>;
	}

	registry<C, V>(R: Registry<C, V>): RegistryValue<V> {
		this.#assertDeclaring("registry");
		const value = this.#owner.host.registryRecord(R.name).value(R.version);
		this.#dependencies = appended(this.#dependencies, { kind: "registry", value });
		// Its values are the composition as `R`'s version has it, `V`.
		return value as RegistryValue<V>;
	}

	derive<const S extends readonly (Watchable<unknown> | NativeWatchable<unknown>)[], T extends JsonValue>(
		sources: S,
		compute: (
			values: {
				readonly [I in keyof S]: S[I] extends Watchable<infer V>
					? V
					: S[I] extends NativeWatchable<infer V>
						? V
						: never;
			},
		) => T,
	): Watchable<T> {
		this.#assertDeclaring("derive");
		// The values are the sources' values, in order; the result is `T`.
		const derive = new Derive(sources, compute as (values: readonly unknown[]) => T, this.#owner.host.batch);
		this.#derives = appended(this.#derives, derive);
		return derive as unknown as Watchable<T>;
	}

	liveQuery<T, A>(
		query: NamedQuery<T, A>,
		args: A | Watchable<A>,
		range: { readonly first: number },
	): Watchable<{ rows: T[]; more: boolean }> {
		this.#assertDeclaring("liveQuery");
		const { host, label } = this.#owner;
		const at = readerSite(host, label, () => this.#owner.moved());
		const { reader, source } = rowsReader(at, query, args, range);
		this.#readers = appended(this.#readers, reader);
		// Its value is what `present` builds from the query's items.
		return source as unknown as Watchable<{ rows: T[]; more: boolean }>;
	}

	/**
	 * Runs `admit` with declarations open, then binds what it declared under `context` and follows it: its references
	 * (bound in declaration order, cycles checked for an attempt's), its registries, its derives, and the watchable it
	 * returned. Throws what `admit` throws, a refused request's error, and for a result that is no Chord watchable; its
	 * caller then releases it.
	 */
	declare(admit: (self: AdmitSelf) => unknown, context: Context): void {
		const { host, dependent, label } = this.#owner;
		this.#declaring = context;
		let returned: unknown;
		try {
			returned = admit(this);
		} finally {
			this.#declaring = undefined;
		}
		const source = resolveWatchable(returned);
		if (source === undefined) {
			throw new Error(`${label}: admit returns a JSON watchable of allow(value) or deny(reason)`);
		}
		this.#source = source;
		for (const { binding, contract, params } of this.#references) host.bind(binding, contract, params, context);
		// Once all are bound: a dependency made here may have bound back to the admitted object meanwhile.
		for (const { binding } of this.#references) {
			const { target } = binding;
			if (target !== undefined) dependent?.assertNoCycle(target, context);
		}
		// Told now and at every change of a reference, until the release or `context`'s abort: its owner checks it again.
		const moved = (): void => this.#owner.moved();
		const signal = context.abortSignal;
		if (signal !== undefined && this.#references.length > 0) this.#followUntilAborted(signal);
		for (const dependency of this.dependencies) {
			if (dependency.kind === "registry") {
				// Read until its release: an older version's mapping is kept meanwhile.
				this.#releases = appended(appended(this.#releases, dependency.value.read()), dependency.value.wait(this));
				continue;
			}
			// Aborted already (by what an earlier reference's first telling did, too): this one is not followed.
			if (signal?.aborted) continue;
			const unfollow = dependency.binding.followState(moved);
			if (unfollow === undefined) continue;
			this.#unfollows = appended(this.#unfollows, unfollow);
			// Told now too, its end kept first: this telling may abort the context, which ends this follow as well.
			moved();
		}
		attachDerives(this.#derives, NO_MEMBERS, () => (error) => {
			host.report({ kind: "derive_failed", object: label, error });
		});
		if (!(source instanceof Source)) return;
		source.dependents.add(this);
		// Followed for the decision's life (ERNDL-1242) when it can read a followed member (one of a contract it got): that
		// member has its value while it decides. Any other decision follows nothing (no cost, D134).
		if (getsFollowed(this.#references)) source.follow();
	}

	/**
	 * Brings it to a verdict: once every request is live, the keys it pinned are loaded and its live queries opened
	 * (each named to `long` while it blocks), then the decision is read. Nothing blocks `long` for an allow or a
	 * denial: `parked_long` reports no denial.
	 */
	async settle(long: Blocked, context: Context): Promise<Verdict> {
		const check = checkDependencies(this.dependencies);
		if (check.kind !== "live") {
			const verdict = this.#unsettled(check);
			long.blockedBy(verdict.kind === "parked" && check.kind === "parked" ? check.blocker : undefined);
			return verdict;
		}
		const bindings = this.#references.map(({ binding }) => binding);
		const pinned = await pinKeys(bindings, long, context);
		if (pinned !== undefined) return { kind: "parked", shown: pinned, firstPass: true, cause: pinned.cause };
		const label = `${this.#owner.label}: a live query of its admission`;
		// Without live queries nothing is followed: no wake is made.
		if (this.#readers.length > 0) {
			this.#readerWake ??= { invalidate: () => this.#owner.moved(), sourceRetired: () => {} };
		}
		const reading = await openReaders(this.#readers, this.#readerWake ?? NO_WAKE, long, label, context);
		if (reading.kind !== "ready") {
			// A live query whose read has not run yet keeps the last decision, as a source that only loads does.
			const loading = reading.kind === "parked" && reading.shown.kind === "loading";
			return loading && this.#decided !== undefined ? this.#decided.verdict : reading;
		}
		const verdict = this.#read(context);
		long.blockedBy(undefined);
		return verdict;
	}

	/**
	 * What it says now, after it settled once (its keys loaded, its live queries open): read synchronously, in the flush
	 * of the batch that changed it. The same object as before means nothing changed.
	 */
	now(context: Context): Verdict {
		const check = checkDependencies(this.dependencies);
		return check.kind === "live" ? this.#read(context) : this.#unsettled(check);
	}

	/**
	 * Lets go of everything it declared (once): its references and registry reads released, its derives and live
	 * queries detached. Its owner calls it once the decision that replaces it has bound its own requests, so a source
	 * held only by decisions never loses its last holder across a rebuild (slice 14 §2.2, rule 4).
	 */
	release(): void {
		if (this.#released) return;
		this.#released = true;
		const { label } = this.#owner;
		// Only for what takes it (its derives and live queries): a decision without any made one for nothing (0.3 KiB).
		const takers = this.#readers.length > 0 || this.#derives.length > 0;
		// Left out only when no loop below runs that takes it.
		const ended = (
			takers ? stackless({ code: "released", reason: "ended", message: `${label}: its admission ended` }) : undefined
		) as ChordError;
		this.#unfollow();
		// What it read its last decision from goes (the object, its value): only the verdict is kept, as before.
		const decided = this.#decided;
		if (decided !== undefined && decided.kind !== "released") {
			this.#decided = { kind: "released", verdict: decided.verdict };
		}
		const source = this.#source;
		if (source instanceof Source) {
			source.dependents.delete(this);
			if (getsFollowed(this.#references)) source.unfollow();
		}
		this.#source = undefined;
		const wake = this.#readerWake;
		for (const reader of this.#readers) {
			if (wake !== undefined) reader.source.dependents.delete(wake);
			reader.close(ended);
		}
		for (const derive of this.#derives) derive.detach(ended);
		const releases = this.#releases;
		this.#releases = NO_ITEMS;
		for (const release of releases) release();
		const references = this.#references;
		this.#references = NO_ITEMS;
		for (const { binding } of references) binding.release();
		this.#dependencies = NO_ITEMS;
	}

	/**
	 * Its follows of its references' states end where a wait under the context it declares under would: among the
	 * listeners of a signal that depends on the context's, made now. That place in an abort's dispatch decides what
	 * the decision is still told (after the listeners of the context's own signal and of the signals made from it
	 * before, ahead of those made later: an opener's, a resolver's), so the signal is the price of it (about 1.1 KiB
	 * for a decision with references; the decision itself is its listener, `handleEvent`).
	 */
	#followUntilAborted(signal: AbortSignal): void {
		if (signal.aborted) return;
		this.#ending = AbortSignal.any([signal]);
		this.#ending.addEventListener("abort", this, { once: true });
	}

	/** The context it declared under was aborted (`#followUntilAborted`): it follows its references no more. */
	handleEvent(): void {
		this.#unfollow();
	}

	/** Ends its follows of its references' states; it listens for no abort any more. */
	#unfollow(): void {
		this.#ending?.removeEventListener("abort", this);
		this.#ending = undefined;
		const unfollows = this.#unfollows;
		this.#unfollows = NO_ITEMS;
		for (const unfollow of unfollows) unfollow();
	}

	/** Its source changed in the current batch: its owner checks it in that batch's flush, once however many changed. */
	invalidate(): void {
		if (this.#flushing || this.#released) return;
		this.#flushing = true;
		this.#owner.host.batch.flushing(() => {
			this.#flushing = false;
			if (!this.#released) this.#owner.moved();
		});
	}

	/** A retired document under its source is a change of its value, which `invalidate` tells. */
	sourceRetired(): void {}

	/** A registry it reads changed whether its value is usable. */
	dependencyMoved(): void {
		this.#owner.moved();
	}

	/** A registry it reads closed with its host: the host ends its owner. */
	closed(): void {}

	/**
	 * What a check that found a request not live says: broken; parked on a failure; or, only loading, the last decision
	 * (a provider restarting or a link down changes no access), `loading` before the first.
	 */
	#unsettled(check: Exclude<Check, { readonly kind: "live" }>): Verdict {
		if (check.kind === "broken") return check;
		if (check.shown.kind === "loading" && this.#decided !== undefined) return this.#decided.verdict;
		return { kind: "parked", shown: check.shown, firstPass: check.firstPass, cause: parkedCause(check) };
	}

	/**
	 * Reads the decision. A read that throws (a derive of `admit`, a failed live query) is a failed source: parked
	 * `failed { waiting }` on it. Plugin code is bundled without type checks (declaration policy): a value that is
	 * neither `allow(value)` nor `deny(reason)` breaks.
	 */
	#read(context: Context): Verdict {
		const { label } = this.#owner;
		const source = this.#source;
		// A followed member it reads has no value yet (ERNDL-1242: it runs now, followed through it): it loads, keeping
		// the last decision, as a source that only loads does.
		if (source instanceof Source && source.start().kind === "none") return this.#decided?.verdict ?? loading(label);
		let decision: unknown;
		try {
			decision = source?.value;
		} catch (error) {
			const shown = waitingOn(`${label}: its admission`, asChordError(error, label));
			return { kind: "parked", shown, firstPass: true, cause: shown.cause };
		}
		const decided = this.#decided;
		// The object it was read from last (a derive that did not recompute, a constant): that decision, read no more
		// (values handed to Chord are immutable by convention).
		if (decided !== undefined && decided.kind !== "released" && decision === decided.decision) return decided.verdict;
		const { kind, value, reason, message } = (decision ?? {}) as {
			kind?: unknown;
			value?: JsonValue;
			reason?: unknown;
			message?: unknown;
		};
		if (kind === "allow" && value !== undefined) {
			const { version } = this.#owner;
			// A route's value goes on as it is; an object's is read against its contract's ticks.
			if (version === undefined) {
				countWalk(context);
				return this.#allowRoute(decision, value);
			}
			return this.#allowObject(decision, value, version, label, context);
		}
		if (kind === "deny" && typeof reason === "string") {
			if (message !== undefined && !isMessageData(message)) {
				const error = new Error(`its denial's message is no message as data (MessageSchema): ${reason}`);
				return { kind: "broken", error: asChordError(error, label) };
			}
			countWalk(context);
			return this.#deny(decision, reason, message);
		}
		const error = new Error("its admission's value is neither allow(value) nor deny(reason)");
		return { kind: "broken", error: asChordError(error, label) };
	}

	/**
	 * An object's allowed value: an object whose `granted` is none or a list of the version's ticks (else it breaks and
	 * counts no walk), compared with the value the last allow was read from, the other fields field by field. Its ticks
	 * count by their closure (the ticks they give included: `["moderate"]` is `["moderate", "export"]` when moderate gives
	 * export, D153 Q8): up to 60 ticks as bits, so an equal read compares two numbers; a larger contract compares the
	 * listed ticks (sorted, once each) with the last read's first, and only another listing is expanded to its closure.
	 * An equal read is that decision, kept as read from this value from now on; any other makes the new one.
	 */
	#allowObject(decision: unknown, value: JsonValue, version: VersionData, label: string, context: Context): Verdict {
		if (typeof value !== "object" || value === null || Array.isArray(value)) {
			return brokenRead("its admission's value is an object (allow({ granted, ...data }))", label);
		}
		const listed = value.granted;
		const ticks = version.tickNames;
		const isWide = ticks.length > 2 * BITS;
		// The closure as bits of its ticks' indexes (a contract of up to 60 ticks): repeated names, their order and
		// ticks another listed one gives do not count.
		let low = 0;
		let high = 0;
		let names: readonly string[] = NO_ITEMS;
		if (listed !== undefined) {
			if (!Array.isArray(listed)) return brokenRead("its admission's granted is a list of tick names", label);
			// The table only for a listed name: a version whose decisions grant none never makes its index.
			if (listed.length > 0) {
				const table = grantTable(version);
				// Indexed: a for-of allocates an iterator per list.
				for (let index = 0; index < listed.length; index++) {
					const name = listed[index];
					const at = typeof name === "string" ? table.indexes.get(name) : undefined;
					if (at === undefined) {
						return brokenRead(`its admission granted ${JSON.stringify(name)}: no tick of its contract`, label);
					}
					if (isWide) continue;
					low |= table.low[at]!;
					high |= table.high[at]!;
				}
				// A larger contract: the listed names, sorted and once each, as main compared them (decision 6).
				if (isWide) names = [...new Set(listed as string[])].sort();
			}
		}
		countWalk(context);
		const last = this.#decided?.kind === "allow" ? this.#decided : undefined;
		const sameNames =
			last !== undefined && (isWide ? sameList(names, last.listed) : last.low === low && last.high === high);
		if (sameNames && sameJson(last.value, value, "granted")) return readAgain(last, decision, value);
		let granted: ReadonlySet<string>;
		// The same names with other data: the last granted set, nothing expanded or looked up again.
		if (sameNames) granted = last.verdict.granted;
		else {
			const closure = !isWide
				? namesOfBits(ticks, low, high)
				: names.length === 0
					? NO_ITEMS
					: closureOf(version, names);
			if (isWide && last !== undefined && sameList(closure, namesOf(last.verdict.granted))) {
				// A larger contract's other listing of the same closure: that decision with the same data (D153 Q8).
				if (sameJson(last.value, value, "granted")) {
					last.listed = names;
					return readAgain(last, decision, value);
				}
				granted = last.verdict.granted;
			} else granted = closure.length === 0 ? NO_GRANTS : grantedSet(version, closure);
		}
		const { granted: _, ...data } = value;
		const verdict: Allowed = { kind: "allow", value: { ...data, granted } as AdmittedValue, granted };
		this.#decided = { kind: "allow", verdict, decision, value, low, high, listed: names };
		return verdict;
	}

	/** A route's allowed value, passed on as it is: compared with the value the last allow was read from. */
	#allowRoute(decision: unknown, value: JsonValue): Allowed {
		const last = this.#decided?.kind === "allow" ? this.#decided : undefined;
		if (last !== undefined && sameJson(last.value, value)) return readAgain(last, decision, value);
		const verdict: Allowed = { kind: "allow", value, granted: NO_GRANTS };
		this.#decided = { kind: "allow", verdict, decision, value, low: 0, high: 0, listed: NO_ITEMS };
		return verdict;
	}

	/** A denial (its message checked, its walk counted): the last one when its reason and message are the same. */
	#deny(decision: unknown, reason: string, message: unknown): Denied {
		const last = this.#decided?.kind === "deny" ? this.#decided : undefined;
		if (last !== undefined && last.reason === reason && sameJson(last.message, message)) {
			last.decision = decision;
			last.message = message;
			return last.verdict;
		}
		// Checked by the caller: a message as data.
		const details = message === undefined ? undefined : { message: message as MessageData };
		const verdict: Denied = { kind: "deny", error: forbidden(reason, details) };
		this.#decided = { kind: "deny", verdict, decision, reason, message };
		return verdict;
	}

	/** The context `admit` runs under; outside it, `declaration` is refused. */
	#assertDeclaring(declaration: string): Context {
		const declaring = this.#declaring;
		if (declaring === undefined) {
			throw new Error(`${this.#owner.label}: self.${declaration} is valid only in admit`);
		}
		return declaring;
	}
}

function brokenRead(message: string, label: string): Extract<Verdict, { readonly kind: "broken" }> {
	return { kind: "broken", error: asChordError(new Error(message), label) };
}

/** The bits of one word of a decision's names: small integers in every tier of V8 (a 31st bit is not). */
const BITS = 30;

/** The closure of `listed` (ticks of `version`): every tick they grant, sorted, once each (a larger contract's read). */
function closureOf(version: VersionData, listed: readonly string[]): readonly string[] {
	const { indexes } = grantTable(version);
	const ticks = new Set<string>();
	for (const name of listed) for (const tick of version.ticks[indexes.get(name)!]!.closure) ticks.add(tick);
	return [...ticks].sort();
}

/** The ticks whose indexes `low` and `high` have, in the ticks' order (sorted, `fingerprint.ts`). */
function namesOfBits(ticks: readonly string[], low: number, high: number): readonly string[] {
	if (low === 0 && high === 0) return NO_ITEMS;
	const names: string[] = [];
	for (let at = 0; at < ticks.length; at++) {
		const seen = at < BITS ? low & (1 << at) : high & (1 << (at - BITS));
		if (seen !== 0) names.push(ticks[at]!);
	}
	return names;
}

/** Whether two of Chord's sorted name lists are the same. */
function sameList(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) return false;
	for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
	return true;
}

/** One walk of a decision's value per read, as canonical JSON counted it. */
function countWalk(context: Context): void {
	chordMetrics(context.telemetry.metrics).counter("chord.data.walks").add(1);
}

/**
 * The last allow a decision read: its verdict, the decision object and value it was read from (the latest of equal
 * ones: an earlier object is not kept; values are immutable by convention), its closure as bits of its ticks'
 * indexes (a contract of up to 60 ticks; none for a route or a larger contract) and a larger contract's listed ticks.
 */
type DecidedAllow = {
	readonly kind: "allow";
	readonly verdict: Allowed;
	decision: unknown;
	value: JsonValue;
	readonly low: number;
	readonly high: number;
	/**
	 * A larger contract's listed ticks, sorted and once each (none otherwise): what its next read compares first. Chord's
	 * own copy (never the value's list), replaced when another listing reads as the same closure.
	 */
	listed: readonly string[];
};

/** An equal read of `decision` and `value`: `last`'s verdict, kept as read from them. */
function readAgain(last: DecidedAllow, decision: unknown, value: JsonValue): Allowed {
	last.decision = decision;
	last.value = value;
	return last.verdict;
}

/** What a decision read last: an allow, a denial with what it was read from, or once released only the verdict. */
type Decided =
	| DecidedAllow
	| { readonly kind: "deny"; readonly verdict: Denied; decision: unknown; readonly reason: string; message: unknown }
	| { readonly kind: "released"; readonly verdict: Allowed | Denied };

/**
 * The granted set of the closure `names` (ticks of `version`, sorted, without duplicates, not empty): the ticks and the
 * members they give (D149), one set per version and closure while any decision has it, shared by every decision that
 * grants it (a thousand callers granted the same ticks keep one set; the members are added once, when it is made).
 * Found by a hash of the ticks' indexes and compared name by name with its ticks (no key made per lookup). Held
 * weakly: a set goes with the last decision that granted it, its entry right after, and all of a version's with it.
 */
function grantedSet(version: VersionData, names: readonly string[]): ReadonlySet<string> {
	const sets = grantTable(version);
	const { buckets, indexes } = sets;
	// Every index mixed in, in the names' (sorted) order (FNV-1a over 32 bits): an OR of index bits modulo 31 put every
	// combination of a contract with more than 31 ticks that shares 31 of them into one bucket. Collisions are told
	// apart name by name.
	let hash = 0x811c9dc5;
	for (let index = 0; index < names.length; index++) {
		hash = Math.imul(hash ^ (indexes.get(names[index]!)! + 1), 0x01000193);
	}
	const bucket = buckets.get(hash);
	if (bucket !== undefined) {
		for (let index = 0; index < bucket.length; index++) {
			const granted = bucket[index]!.deref();
			if (granted !== undefined && sameList(namesOf(granted), names)) return granted;
		}
	}
	const granted = new Set<string>(names);
	// `ticks` and `tickNames` are both sorted: an index is a tick's in both.
	for (const name of names) for (const member of version.ticks[indexes.get(name)!]!.members) granted.add(member);
	setNames.set(granted, names);
	const ref = new WeakRef<ReadonlySet<string>>(granted);
	if (bucket === undefined) buckets.set(hash, [ref]);
	else bucket.push(ref);
	sets.collected.register(granted, { hash, ref });
	return granted;
}

/**
 * The sorted ticks of a granted set (`grantedSet`'s, or none): what a decision compares a read's closure with, by
 * position. Kept with the set, weakly.
 */
function namesOf(granted: ReadonlySet<string>): readonly string[] {
	return setNames.get(granted) ?? NO_ITEMS;
}

const setNames = new WeakMap<ReadonlySet<string>, readonly string[]>();

/** A version's granted sets by the hash of their ticks, each while a decision has it. */
type Buckets = Map<number, WeakRef<ReadonlySet<string>>[]>;

/**
 * A version's grant table: each tick's index, each tick's closure as bits of those indexes (two words: a contract of
 * up to 60 ticks; none above), its granted sets' buckets and the registry that drops a collected set's entry; owned by
 * the version's entry alone (the registry's holdings name no table), so a set an app keeps keeps neither the buckets
 * nor their registrations once the version is gone.
 */
type GrantedSets = {
	readonly indexes: ReadonlyMap<string, number>;
	readonly low: readonly number[];
	readonly high: readonly number[];
	readonly buckets: Buckets;
	readonly collected: FinalizationRegistry<{ readonly hash: number; readonly ref: WeakRef<ReadonlySet<string>> }>;
};

/**
 * The grant table of `version`, made by the first use. A function of its own: the registry's callback closes over this
 * function's variables alone.
 */
function grantTable(version: VersionData): GrantedSets {
	let table = grantedSets.get(version);
	if (table === undefined) {
		const buckets: Buckets = new Map();
		// Drops the entry of a collected set (its bucket with it when it was the last).
		const collected = new FinalizationRegistry<{ readonly hash: number; readonly ref: WeakRef<ReadonlySet<string>> }>(
			({ hash, ref }) => {
				const bucket = buckets.get(hash);
				if (bucket === undefined) return;
				const index = bucket.indexOf(ref);
				if (index >= 0) bucket.splice(index, 1);
				if (bucket.length === 0) buckets.delete(hash);
			},
		);
		const { tickNames, ticks } = version;
		const indexes = new Map(tickNames.map((tick, index) => [tick, index]));
		const low: number[] = [];
		const high: number[] = [];
		if (tickNames.length <= 2 * BITS) {
			for (const { closure } of ticks) {
				let lowBits = 0;
				let highBits = 0;
				for (const tick of closure) {
					const at = indexes.get(tick)!;
					if (at < BITS) lowBits |= 1 << at;
					else highBits |= 1 << (at - BITS);
				}
				low.push(lowBits);
				high.push(highBits);
			}
		}
		table = { indexes, low, high, buckets, collected };
		grantedSets.set(version, table);
	}
	return table;
}

/** The granted sets of each version: gone with the version. */
const grantedSets = new WeakMap<VersionData, GrantedSets>();

/**
 * Refuses `self.job` in an admitted type's factory (slice 14 §2.1), in an attempt and in staging: work for a person
 * outlives the person's access, so it lives in a `local` store, carries the person in its arguments and asks the
 * person's access again on every run.
 */
export function refuseAdmittedJob(served: Served, label: string): void {
	if (served.kind !== "remote" || served.admission === undefined) return;
	throw new Error(
		`${label}: self.job is not declared in an admitted object: work for a person lives in a local store`,
	);
}

/**
 * What a denial rejects the calls running for the denied caller with (slice 14 §2.2): `forbidden/revoked`, naming
 * `label` and the denial's reason, with its details (the message for the person, slice 15 §2). The denied object
 * itself shows `denial`, `forbidden` with the reason alone and the same details.
 */
export function revoked(label: string, denial: ChordError): ChordError {
	const { details } = denial;
	return new ChordError({ code: "forbidden", reason: "revoked", message: `${label}: ${denial.message}`, details });
}

/** A decision that loads: parked `loading` on its admission (a followed member it reads has no value yet). */
function loading(label: string): Verdict {
	const error = new ChordError({ code: "unavailable", message: `${label}: its admission is loading` });
	return { kind: "parked", shown: LOADING, firstPass: false, cause: waitingFor(label, error) };
}
