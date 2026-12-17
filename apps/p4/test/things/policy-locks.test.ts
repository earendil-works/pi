// A seeded kind's lock in the store (`policy-locks.ts`, `lookup.ts`, target §4 "Policy"): a request gates the kind
// from the install that makes it, every field frozen and no seed bound; an install that changes nothing keeps its
// state, a changed lock or a new registration gates it anew, a restore's end gates it anew with no seed bound; a bind
// binds the seed and the converted values, a settle puts it in force (a frozen field holding the value read) or, failed,
// releases the Pi's own lock and holds a stronger layer's closed; a released lock is gated again before a retry; a
// bind or settle for an older request changes nothing. What a change asks of the World: entering or leaving the locked
// set, or binding a seed, its access and rows; a state change within it, its seed only; new values, nothing. A lookup
// over the locks answers a kind in force with its locked rung table and names a locked kind's seed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bool, type KindName, type TableItem, type ThingId } from "@earendil-works/p4/v1";
import type { RegisteredKind } from "../../src/things/contract.server.ts";
import { lookupOf } from "../../src/things/lookup.ts";
import { compilePolicy, type LayerInput } from "../../src/things/policy-compile.ts";
import { LockRequests, type Locks, lockChange, NO_LOCKS } from "../../src/things/policy-locks.ts";
import { ticksAt } from "../../src/things/rung-table.ts";
import { Board } from "./kinds.ts";
import { AT } from "./policies.ts";

const KIND = Board.name;
const SEED = "seed-1" as ThingId;

/** The board as a seeded kind whose lock withholds Write (a whole-switch lock over `on` and `notes`). */
const registered = (): TableItem<RegisteredKind> => ({
	value: {
		...Board.info,
		served: [],
		policy: {
			kind: KIND,
			level: "thing",
			implements: "",
			restrict: "none",
			seeded: true,
			values: { on: bool(), notes: bool() },
			withholds: ["write"],
		},
	},
	plugin: "test",
});

/** The Pi's own layer with `kinds`. */
const pi = (kinds: LayerInput["kinds"]): LayerInput => ({
	layer: "pi",
	label: "pi.json",
	kinds,
	unreadable: undefined,
});

/** A lock on the board with `on` set to `on`, by `layer`. */
const locking = (on: boolean, layer: "pi" | "admin" = "pi"): LayerInput => ({
	...pi({ [KIND]: { value: { on }, lock: true } }),
	layer,
});

/** What a change asks of the World, as sorted lists. */
function asked(before: Locks, now: Locks) {
	const into = { kinds: new Set<KindName>(), things: new Set<ThingId>(), access: new Set<KindName>() };
	lockChange(before, now, into);
	return { kinds: [...into.kinds], things: [...into.things], access: [...into.access] };
}

describe("a lock request", () => {
	it("gates the kind from its install, frozen and unbound; an install changing nothing keeps its state", () => {
		const requests = new LockRequests();
		const kinds = new Map([[KIND, registered()]]);
		const compiled = compilePolicy([locking(true)], AT);
		const first = requests.install(undefined, compiled, kinds, false);
		const gate = first.gates.get(KIND)!;
		assert.deepEqual([gate.kind, gate.by, gate.seed], ["applying", "pi", ""]);
		assert.deepEqual(
			[...gate.fields],
			[
				["on", { kind: "frozen" }],
				["notes", { kind: "frozen" }],
			],
		);
		const again = requests.install(
			first,
			compilePolicy([locking(true)], { ...AT, generation: 2 }, compiled),
			kinds,
			false,
		);
		assert.equal(again.gates.get(KIND), gate, "the same request, the same entry");
		const changed = requests.install(
			again,
			compilePolicy([locking(false)], { ...AT, generation: 3 }, compiled),
			kinds,
			false,
		);
		assert.notEqual(changed.gates.get(KIND), gate, "a changed value: requested anew");
		const renewed = requests.install(
			changed,
			compilePolicy([locking(false)], { ...AT, generation: 3 }),
			new Map([[KIND, registered()]]),
			false,
		);
		assert.notEqual(renewed.gates.get(KIND)?.registration, gate.registration, "a new registration: gated anew");
	});

	it("binds the seed and values, then is in force with a frozen field at its read value", () => {
		const requests = new LockRequests();
		const kinds = new Map([[KIND, registered()]]);
		const gated = requests.install(undefined, compilePolicy([locking(true)], AT), kinds, false);
		const serial = requests.requests.get(KIND)!.serial;
		const bound = requests.bind(gated, KIND, serial, SEED, new Map([["on", true]]))!;
		assert.deepEqual(asked(gated, bound), { kinds: [KIND], things: [], access: [KIND] }, "a seed bound: access");
		assert.equal(requests.bind(bound, KIND, serial, SEED, new Map([["on", true]])), undefined, "the same binding");
		assert.equal(requests.bind(bound, KIND, serial - 1, SEED, new Map()), undefined, "an older request: fenced");
		const inForce = requests.settle(bound, KIND, serial, {
			kind: "verified",
			read: new Map([
				["on", true],
				["notes", false],
			]),
		})!;
		const entry = inForce.locked.get(KIND)!;
		assert.deepEqual(
			[...entry.fields],
			[
				["on", { kind: "value", value: true }],
				["notes", { kind: "value", value: false }],
			],
		);
		assert.deepEqual(
			asked(bound, inForce),
			{ kinds: [], things: [SEED], access: [] },
			"within the set: the seed only",
		);
	});

	it("releases the Pi's own failed lock, holds device policy's closed, and gates a released one again", () => {
		const requests = new LockRequests();
		const kinds = new Map([[KIND, registered()]]);
		const own = requests.install(undefined, compilePolicy([locking(true)], AT), kinds, false);
		const serial = requests.requests.get(KIND)!.serial;
		const bound = requests.bind(own, KIND, serial, SEED, new Map())!;
		const released = requests.settle(bound, KIND, serial, { kind: "failed", why: "waiting" })!;
		assert.deepEqual([released.gates.has(KIND), released.locked.has(KIND)], [false, false]);
		assert.deepEqual(asked(bound, released), { kinds: [KIND], things: [], access: [KIND] }, "leaving the set");
		const regated = requests.regate(released, KIND, serial)!;
		assert.deepEqual([regated.gates.get(KIND)?.kind, regated.gates.get(KIND)?.seed], ["applying", SEED]);
		const admin = new LockRequests();
		const gated = admin.install(undefined, compilePolicy([locking(true, "admin")], AT), kinds, false);
		const adminSerial = admin.requests.get(KIND)!.serial;
		const closed = admin.settle(gated, KIND, adminSerial, { kind: "failed", why: "can't apply" })!;
		assert.deepEqual([closed.gates.get(KIND)?.kind, closed.locked.has(KIND)], ["heldClosed", false]);
		assert.equal(admin.settle(closed, KIND, adminSerial, { kind: "failed", why: "can't apply" }), undefined);
	});

	it("is gated anew with no seed bound at a restore's end", () => {
		const requests = new LockRequests();
		const kinds = new Map([[KIND, registered()]]);
		const compiled = compilePolicy([locking(true)], AT);
		const gated = requests.install(undefined, compiled, kinds, false);
		const serial = requests.requests.get(KIND)!.serial;
		const bound = requests.bind(gated, KIND, serial, SEED, new Map([["on", true]]))!;
		const inForce = requests.settle(bound, KIND, serial, {
			kind: "verified",
			read: new Map([
				["on", true],
				["notes", false],
			]),
		})!;
		const restored = requests.install(inForce, compiled, kinds, true);
		assert.deepEqual(
			[restored.gates.get(KIND)?.kind, restored.gates.get(KIND)?.seed, restored.locked.has(KIND)],
			["applying", "", false],
		);
		assert.notEqual(requests.requests.get(KIND)!.serial, serial);
	});
});

describe("a lookup over the locks", () => {
	it("answers a kind in force with its locked table, and names a locked kind's seed", () => {
		const item = registered();
		const table = new Map([[KIND, item]]);
		const requests = new LockRequests();
		const gated = requests.install(undefined, compilePolicy([locking(true)], AT), table, false);
		const serial = requests.requests.get(KIND)!.serial;
		const bound = requests.bind(gated, KIND, serial, SEED, new Map([["on", true]]))!;
		const inForce = requests.settle(bound, KIND, serial, {
			kind: "verified",
			read: new Map([
				["on", true],
				["notes", false],
			]),
		})!;
		const free = lookupOf(table, new Map(), NO_LOCKS)(() => undefined);
		const gatedLookup = lookupOf(table, new Map(), bound)(() => undefined);
		const lockedLookup = lookupOf(table, new Map(), inForce)(() => undefined);
		assert.ok(ticksAt(free.tableOf(KIND), "editor", "people").has("write"));
		assert.ok(ticksAt(gatedLookup.tableOf(KIND), "editor", "people").has("write"), "gated: the table as it is");
		assert.ok(!ticksAt(lockedLookup.tableOf(KIND), "admin", "people").has("write"), "in force: Write withheld");
		assert.deepEqual(
			[free.lockedSeed(KIND), gatedLookup.lockedSeed(KIND), lockedLookup.lockedSeed(KIND)],
			[undefined, SEED, SEED],
		);
	});
});
