// A seeded kind's lock as the things store keeps it (target §4, "Policy"): the requests the compile makes and their
// states in the installed snapshot (`PolicyNow.gates`, `.locked`). A request gates the kind from the install that makes
// it (`applying`, every locked field frozen, bound to the seeded thing the store has, or to the one made later), at
// every install that could change what the store holds (a new registration, a compile changing the lock or its values,
// a restore's end); the kind's pusher binds the converted values (`bind`), pushes, reads, and settles it: in force once
// the read matches the bound values, else released (the Pi's own lock) or held closed (device policy's or the
// organization's). Each request has a serial: a pusher's bind or settle for an older one is refused (the registration
// and generation fence). Each attempt has its own deadline: a released request bound again starts a new attempt, so a
// settle never puts a lock in force on a read made before its release. Never inferred from a record or an earlier
// state: only a verified read puts a lock in force. Synchronous, in memory: the store installs the result.

import type { JsonValue, KindName, MessageData, TableItem, ThingId } from "@earendil-works/pi-roam/v1";
import type { RegisteredKind } from "./contract.server.ts";
import { messages } from "./messages.ts";
import type { LockEntry, LockedField, LockGate, PolicyNow } from "./policy.ts";
import { type CompiledPolicy, type KindPolicy, sameMessage } from "./policy-compile.ts";
import { sameValue } from "./world-rows.ts";

/** A kind's lock request: its serial (a pusher's fence) and what it was made for. */
export type LockRequest = {
	readonly serial: number;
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

/**
 * How a pusher settles a request: by what it read of each locked field (in force when every bound field reads its value,
 * a frozen one held at the value read), or failed with a value-free reason.
 */
export type LockOutcome =
	| { readonly kind: "read"; readonly read: ReadonlyMap<string, JsonValue> }
	| { readonly kind: "failed"; readonly why: MessageData };

/**
 * What a settle did: `locks`, the locks to install (`undefined`: nothing changed); `taken`, whether the outcome was judged
 * against the request's current attempt. A read is not taken when the request isn't being applied any more (its
 * deadline released it or held it closed while the pusher read): the pusher gates it again and reads afresh.
 */
export type Settled = { readonly locks: Locks | undefined; readonly taken: boolean };

/** Why a lock whose store doesn't read its bound value failed. */
export const NOT_HELD: MessageData = messages.message("policyLockNotHeld");

/** The lock requests of one store attempt and their states (see the file's head). */
export class LockRequests {
	#requests: ReadonlyMap<KindName, LockRequest> = new Map();
	#serial = 0;

	/** The requests now, by kind. */
	get requests(): ReadonlyMap<KindName, LockRequest> {
		return this.#requests;
	}

	/**
	 * The locks of an install of `compiled` over the kinds registered now `kinds`, `before` the snapshot installed: an
	 * unchanged request keeps its state, a new one (a new registration, a changed lock or values) is gated, bound to the
	 * kind's seeded thing when the store has it (`seedOf`); `anew`: every request is new (a restore's end: what the store
	 * holds changed).
	 */
	install(
		before: Locks | undefined,
		compiled: CompiledPolicy,
		kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>>,
		anew: boolean,
		seedOf: (kind: KindName) => ThingId | undefined,
	): Locks {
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
			const request = { serial: ++this.#serial, policy, lock: policy.lock, registration: value };
			requests.set(name, request);
			gates.set(name, applying(request, seedOf(name) ?? ""));
		}
		this.#requests = requests;
		return { gates, locked };
	}

	/**
	 * `now`'s locks with kind `kind`'s seeded thing `seed`, just made, bound into its gate where none was bound yet (from
	 * then on only that thing is frozen); `undefined` when there is nothing to change.
	 */
	seedMade(now: Locks, kind: KindName, seed: ThingId): Locks | undefined {
		const gate = now.gates.get(kind);
		if (gate === undefined || gate.seed !== "") return undefined;
		return { gates: replaced(now.gates, kind, { ...gate, seed }), locked: now.locked };
	}

	/**
	 * `now`'s locks with request `serial` of kind `kind` bound to its seeded thing `seed` and the converted values
	 * `values` (a locked field without one stays frozen). A request released or held closed is gated again first, its
	 * attempt starting now (a later success never activates directly: it is read again under the new gate). `undefined`
	 * when there is nothing to change: an older request, one in force, or the same binding.
	 */
	bind(
		now: Locks,
		kind: KindName,
		serial: number,
		seed: ThingId,
		values: ReadonlyMap<string, JsonValue>,
	): Locks | undefined {
		const request = this.#current(kind, serial);
		if (request === undefined || now.locked.has(kind)) return undefined;
		const was = now.gates.get(kind);
		const gate = was?.kind === "applying" ? was : applying(request, seed);
		const fields = new Map<string, LockedField>();
		for (const field of request.lock.fields) {
			const value = values.get(field);
			fields.set(field, value === undefined ? FROZEN : { kind: "value", value });
		}
		if (gate === was && gate.seed === seed && sameFields(gate.fields, fields)) return undefined;
		return { gates: replaced(now.gates, kind, { ...gate, seed, fields }), locked: now.locked };
	}

	/**
	 * `now`'s locks with request `serial` of kind `kind` settled by `outcome` (see `Settled`). A read settles only a
	 * request being applied: in force when every bound field reads its value (each frozen field holding the value read),
	 * else failed. Failed: the Pi's own lock released, a stronger layer's held closed with the reason.
	 */
	settle(now: Locks, kind: KindName, serial: number, outcome: LockOutcome): Settled {
		const request = this.#current(kind, serial);
		const gate = now.gates.get(kind);
		if (request === undefined || now.locked.has(kind)) return UNCHANGED;
		if (outcome.kind === "failed")
			return { locks: gate === undefined ? undefined : failed(now, kind, request, gate, outcome.why), taken: true };
		if (gate?.kind !== "applying") return NOT_TAKEN;
		const fields = new Map<string, LockedField>();
		for (const [field, locked] of gate.fields) {
			const read = outcome.read.get(field);
			if (locked.kind === "value" && (read === undefined || !sameValue(read, locked.value)))
				return { locks: failed(now, kind, request, gate, NOT_HELD), taken: true };
			fields.set(field, locked.kind === "value" || read === undefined ? locked : { kind: "value", value: read });
		}
		const entry: LockEntry = { by: gate.by, seed: gate.seed, registration: gate.registration, fields };
		return { locks: { gates: without(now.gates, kind), locked: replaced(now.locked, kind, entry) }, taken: true };
	}

	/**
	 * `now`'s locks with request `serial` of kind `kind` failed for `why` at its deadline: only while it is being applied
	 * in the attempt begun at `since` (a request gated again has a deadline of its own); else `undefined`.
	 */
	expire(now: Locks, kind: KindName, serial: number, since: number, why: MessageData): Locks | undefined {
		const request = this.#current(kind, serial);
		const gate = now.gates.get(kind);
		if (request === undefined || gate?.kind !== "applying" || gate.since !== since) return undefined;
		return failed(now, kind, request, gate, why);
	}

	/** Kind `kind`'s request when it is `serial` (the fence). */
	#current(kind: KindName, serial: number): LockRequest | undefined {
		const request = this.#requests.get(kind);
		return request?.serial === serial ? request : undefined;
	}
}

/** Nothing changed, the outcome taken (an older request, or one in force). */
const UNCHANGED: Settled = { locks: undefined, taken: true };

/** Nothing changed, the read not taken: the request isn't being applied now. */
const NOT_TAKEN: Settled = { locks: undefined, taken: false };

/**
 * `now`'s locks with request `request`'s gate `gate` failed for `why`: the Pi's own lock released, a stronger layer's
 * held closed; `undefined` when held closed for the same reason already.
 */
function failed(now: Locks, kind: KindName, request: LockRequest, gate: LockGate, why: MessageData): Locks | undefined {
	if (request.lock.by === "pi") return { gates: without(now.gates, kind), locked: now.locked };
	if (gate.kind === "heldClosed" && sameMessage(gate.why, why)) return undefined;
	const { by, seed, registration, fields } = gate;
	return {
		gates: replaced(now.gates, kind, { kind: "heldClosed", why, by, seed, registration, fields }),
		locked: now.locked,
	};
}

/** A frozen locked field: only unchanged writes pass. */
const FROZEN: LockedField = { kind: "frozen" };

/** Request `request` gated as `applying` from now (a new attempt), its fields frozen, bound to `seed` (`""`: none yet). */
function applying(request: LockRequest, seed: ThingId | ""): LockGate {
	return {
		kind: "applying",
		since: Date.now(),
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
	return sameMessage(a.why, b.why);
}
