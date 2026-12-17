// A seeded kind's lock as the things store keeps it (target §4, "Policy"): the requests the compile makes and their
// states in the installed snapshot (`PolicyNow.gates`, `.locked`). A request gates the kind from the install that makes
// it (`applying`, every locked field frozen, the seed bound once known), at every install that could change what the
// store holds (a new registration, a compile changing the lock or its values, a restore's end); the kind's pusher binds
// the converted values (`bind`), pushes, reads, and settles it: in force once the read matches, else released (the
// Pi's own lock) or held closed (device policy's or the organization's). Each request has a serial: a pusher's bind or
// settle for an older one is refused (the registration and generation fence). Never inferred from a record or an
// earlier state: only a verified settle puts a lock in force. Synchronous, in memory: the store installs the result.

import type { JsonValue, KindName, TableItem, ThingId } from "@earendil-works/p4/v1";
import type { RegisteredKind } from "./contract.server.ts";
import type { LockEntry, LockedField, LockGate, PolicyNow } from "./policy.ts";
import type { CompiledPolicy, KindPolicy } from "./policy-compile.ts";
import { sameValue } from "./world-rows.ts";

/** A kind's lock request: its serial (a pusher's fence), when it was made, and what it was made for. */
export type LockRequest = {
	readonly serial: number;
	/** When the request was installed (`Date.now()`): the deadline counts from it. */
	readonly at: number;
	/** The compile's policy it came from: a new object is a new request. */
	readonly policy: KindPolicy;
	/** Its lock: who requests it, the fields it names. */
	readonly lock: NonNullable<KindPolicy["lock"]>;
	readonly registration: RegisteredKind;
};

/** The lock part of a snapshot: the requests not in force yet (`gates`) and those in force (`locked`). */
export type Locks = Pick<PolicyNow, "gates" | "locked">;

/** No locks. */
export const NO_LOCKS: Locks = { gates: new Map(), locked: new Map() };

/** How a pusher settles a request: verified (each locked field as read), or failed with a value-free reason. */
export type LockOutcome =
	| { readonly kind: "verified"; readonly read: ReadonlyMap<string, JsonValue> }
	| { readonly kind: "failed"; readonly why: string };

/** The lock requests of one store attempt and their states (see the file's head). */
export class LockRequests {
	#requests: ReadonlyMap<KindName, LockRequest> = new Map();
	#serial = 0;
	/** Each kind's seeded thing as last bound: a request gated again binds it from the start. */
	readonly #seeds = new Map<KindName, ThingId>();

	/** The requests now, by kind. */
	get requests(): ReadonlyMap<KindName, LockRequest> {
		return this.#requests;
	}

	/**
	 * The locks of an install of `compiled` over the kinds registered now `kinds`, `before` the snapshot installed: an
	 * unchanged request keeps its state, a new one (a new registration, a changed lock or values) is gated; `anew`: every
	 * request is new and binds no seed yet (a restore's end: what the store holds changed).
	 */
	install(
		before: Locks | undefined,
		compiled: CompiledPolicy,
		kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>>,
		anew: boolean,
	): Locks {
		if (anew) this.#seeds.clear();
		const requests = new Map<KindName, LockRequest>();
		const gates = new Map<KindName, LockGate>();
		const locked = new Map<KindName, LockEntry>();
		for (const [name, { value }] of kinds) {
			if (value.policy.withholds === undefined) continue;
			const policy = compiled.of(value.policy);
			if (policy?.lock === undefined) continue;
			const was = this.#requests.get(name);
			if (!anew && was !== undefined && was.policy === policy && was.registration === value) {
				requests.set(name, was);
				const gate = before?.gates.get(name);
				if (gate !== undefined) gates.set(name, gate);
				const held = before?.locked.get(name);
				if (held !== undefined) locked.set(name, held);
				continue;
			}
			const request = { serial: ++this.#serial, at: Date.now(), policy, lock: policy.lock, registration: value };
			requests.set(name, request);
			// The seed doesn't change with a new registration or values; after a restore it is bound again.
			gates.set(name, applying(request, this.#seeds.get(name) ?? ""));
		}
		this.#requests = requests;
		return { gates, locked };
	}

	/**
	 * `now`'s locks with request `serial` of kind `kind` bound to its seeded thing `seed` and the converted values
	 * `values` (a locked field without one stays frozen); `undefined` when there is nothing to change: an older request,
	 * one not gated (in force or released), or the same binding.
	 */
	bind(
		now: Locks,
		kind: KindName,
		serial: number,
		seed: ThingId,
		values: ReadonlyMap<string, JsonValue>,
	): Locks | undefined {
		const request = this.#current(kind, serial);
		const gate = now.gates.get(kind);
		if (request === undefined || gate === undefined) return undefined;
		const fields = new Map<string, LockedField>();
		for (const field of request.lock.fields) {
			const value = values.get(field);
			fields.set(field, value === undefined ? FROZEN : { kind: "value", value });
		}
		this.#seeds.set(kind, seed);
		if (gate.seed === seed && sameFields(gate.fields, fields)) return undefined;
		return { gates: replaced(now.gates, kind, { ...gate, seed, fields }), locked: now.locked };
	}

	/**
	 * `now`'s locks with gated request `serial` of kind `kind` settled by `outcome`: verified, in force (each frozen field
	 * holding the value read); failed, the Pi's own lock released and a stronger layer's held closed with the reason.
	 * `undefined` when there is nothing to change (an older request, one not gated, held closed for the same reason).
	 */
	settle(now: Locks, kind: KindName, serial: number, outcome: LockOutcome): Locks | undefined {
		const request = this.#current(kind, serial);
		const gate = now.gates.get(kind);
		if (request === undefined || gate === undefined) return undefined;
		if (outcome.kind === "verified") {
			const fields = new Map<string, LockedField>();
			for (const [field, locked] of gate.fields) {
				const read = outcome.read.get(field);
				fields.set(field, locked.kind === "value" || read === undefined ? locked : { kind: "value", value: read });
			}
			const entry: LockEntry = { by: gate.by, seed: gate.seed, registration: gate.registration, fields };
			return { gates: without(now.gates, kind), locked: replaced(now.locked, kind, entry) };
		}
		if (request.lock.by === "pi") return { gates: without(now.gates, kind), locked: now.locked };
		if (gate.kind === "heldClosed" && gate.why === outcome.why) return undefined;
		return {
			gates: replaced(now.gates, kind, { ...gate, kind: "heldClosed", why: outcome.why }),
			locked: now.locked,
		};
	}

	/**
	 * `now`'s locks with request `serial` of kind `kind` gated again (`applying`, its fields frozen, its seed kept) before
	 * a retry: one released or held closed. `undefined`: an older request, or one applying or in force.
	 */
	regate(now: Locks, kind: KindName, serial: number): Locks | undefined {
		const request = this.#current(kind, serial);
		const gate = now.gates.get(kind);
		if (request === undefined || gate?.kind === "applying" || now.locked.has(kind)) return undefined;
		const seed = gate?.seed ?? this.#seeds.get(kind) ?? "";
		return { gates: replaced(now.gates, kind, applying(request, seed)), locked: now.locked };
	}

	/** Kind `kind`'s request when it is `serial` (the fence). */
	#current(kind: KindName, serial: number): LockRequest | undefined {
		const request = this.#requests.get(kind);
		return request?.serial === serial ? request : undefined;
	}
}

/** A frozen locked field: only unchanged writes pass. */
const FROZEN: LockedField = { kind: "frozen" };

/** Request `request` gated as `applying`, its fields frozen, bound to `seed` (`""`: none yet). */
function applying(request: LockRequest, seed: ThingId | ""): LockGate {
	return {
		kind: "applying",
		by: request.lock.by,
		seed,
		registration: request.registration,
		fields: new Map(request.lock.fields.map((field) => [field, FROZEN])),
	};
}

/** Whether two locked fields maps say the same, field by field. */
function sameFields(a: ReadonlyMap<string, LockedField>, b: ReadonlyMap<string, LockedField>): boolean {
	if (a.size !== b.size) return false;
	for (const [field, x] of a) {
		const y = b.get(field);
		if (y === undefined || x.kind !== y.kind) return false;
		if (x.kind === "value" && y.kind === "value" && !sameValue(x.value, y.value)) return false;
	}
	return true;
}

/** `map` with `key` set to `value` (a new map: a snapshot's maps are never changed). */
function replaced<V>(map: ReadonlyMap<KindName, V>, key: KindName, value: V): ReadonlyMap<KindName, V> {
	return new Map(map).set(key, value);
}

/** `map` without `key`. */
function without<V>(map: ReadonlyMap<KindName, V>, key: KindName): ReadonlyMap<KindName, V> {
	const next = new Map(map);
	next.delete(key);
	return next;
}

/**
 * What the locks' change from `before` to `now` asks of the World, added to `into`: a kind entering or leaving the
 * locked set (gated or in force), or whose bound seed changed, has its access and rows judged again; a kind whose
 * state changed within the set (applying, held closed, in force) has its seed judged again (every row while no seed is
 * bound); a change of bound values alone asks nothing (the commit check reads the snapshot).
 */
export function lockChange(
	before: Locks,
	now: Locks,
	into: { readonly kinds: Set<KindName>; readonly things: Set<ThingId>; readonly access: Set<KindName> },
): void {
	for (const kind of new Set([
		...before.gates.keys(),
		...before.locked.keys(),
		...now.gates.keys(),
		...now.locked.keys(),
	])) {
		const a = before.gates.get(kind) ?? before.locked.get(kind);
		const b = now.gates.get(kind) ?? now.locked.get(kind);
		if (a === b) continue;
		if (a === undefined || b === undefined || a.seed !== b.seed) {
			into.access.add(kind);
			into.kinds.add(kind);
		} else if (!sameState(before.gates.get(kind), now.gates.get(kind))) {
			if (b.seed === "") into.kinds.add(kind);
			else into.things.add(b.seed);
		}
	}
}

/**
 * Whether a kind's lock is in the same state under two gates (`undefined`: in force) as the World tells them apart:
 * applying, held closed (for the same reason), in force.
 */
function sameState(a: LockGate | undefined, b: LockGate | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	if (a.kind === "applying" || b.kind === "applying") return a.kind === b.kind;
	return a.why === b.why;
}
