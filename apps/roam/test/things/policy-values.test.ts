// F2's part of a policy compile (`policy-values.ts`, target §4 "Policy"): per field the strongest layer that sets it
// wins, checked against the kind's file schema; a field a stronger layer sets wrongly is left out with its reason and
// no weaker layer steps in; an unknown field (one an object inherits included) is a problem without its value; a lock
// is requested by the strongest locking layer, naming every value field for a whole-switch lock and the fields the
// files set otherwise (all for a lock with no value); a kind without a lock takes none; values on a kind that takes
// none (a workspace kind too) and under an interface's key are problems; and the compile merges them beside the
// restrictions, an unchanged kind keeping its policy object. Problems are named by escaped JSON pointers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { arr, bool, type KindName, oneOf } from "@earendil-works/pi-roam/v1";
import type { KindFacts } from "../../src/things/kind-facts.ts";
import { compilePolicy, type LayerInput } from "../../src/things/policy-compile.ts";
import { kindValuesOf, valueEntriesOf } from "../../src/things/policy-values.ts";
import { AT } from "./policies.ts";

/** A whole-switch kind: two booleans, Edit withheld while locked. */
const SWITCH: KindFacts = {
	kind: "acme.switch" as KindName,
	level: "thing",
	implements: "",
	restrict: "none",
	seeded: true,
	values: { user: bool(), project: bool() },
	withholds: ["edit"],
};

/** A kind whose lock withholds nothing: two fields, locked one by one. */
const BACKUPISH: KindFacts = {
	...SWITCH,
	kind: "acme.backupish" as KindName,
	values: { enabled: bool(), tools: arr(oneOf("read", "bash")) },
	withholds: [],
};

/** A kind that takes values but no lock. */
const DEFAULTS: KindFacts = { ...SWITCH, kind: "acme.defaults" as KindName, withholds: undefined };

/** A kind that takes no values. */
const PLAIN: KindFacts = { ...SWITCH, kind: "acme.plain" as KindName, values: undefined, withholds: undefined };

/** A layer `layer` with `kinds`. */
function layer(which: LayerInput["layer"], kinds: LayerInput["kinds"]): LayerInput {
	return { layer: which, label: which, kinds, unreadable: undefined };
}

/** `facts`' merged values over `layers`. */
function merged(facts: KindFacts, layers: readonly LayerInput[]) {
	const entries = valueEntriesOf(layers);
	return kindValuesOf(facts, entries.get(facts.kind) ?? [], entries.get(facts.implements) ?? []);
}

describe("values", () => {
	it("take each field from the strongest layer that sets it", () => {
		const got = merged(SWITCH, [
			layer("pi", { "acme.switch": { value: { user: false, project: false } } }),
			layer("admin", { "acme.switch": { value: { project: true } } }),
		])!;
		assert.deepEqual(
			[...got.values],
			[
				["project", { value: true, by: "admin" }],
				["user", { value: false, by: "pi" }],
			],
		);
		assert.deepEqual(got.problems, []);
		assert.equal(got.lock, undefined);
	});

	it("leave out a stronger layer's invalid field, a weaker one not stepping in, and an unknown one", () => {
		const got = merged(SWITCH, [
			layer("admin", { "acme.switch": { value: { user: "yes", colour: "red" } } }),
			layer("pi", { "acme.switch": { value: { user: true } } }),
		])!;
		assert.equal(got.values.has("user"), false);
		assert.deepEqual(
			got.problems.map(({ layer, at }) => [layer, at]),
			[
				["admin", "/kinds/acme.switch/value/user"],
				["admin", "/kinds/acme.switch/value/colour"],
			],
		);
		assert.ok(!JSON.stringify(got.problems).includes("red"), "no value in a problem");
	});

	it("take only the kind's own fields: a key an object inherits (toString) is no such field", () => {
		const got = merged(SWITCH, [layer("pi", { "acme.switch": { value: { toString: "x", user: true } } })])!;
		assert.deepEqual([...got.values.keys()], ["user"]);
		assert.deepEqual(
			got.problems.map(({ at, why }) => [at, why.key]),
			[["/kinds/acme.switch/value/toString", "policyNoSuchField"]],
		);
	});

	it("name their problems by escaped pointers: a kind name's slash and tilde, a field's", () => {
		const odd = { ...PLAIN, kind: "acme/odd~kind" as KindName };
		const got = merged(odd, [layer("pi", { "acme/odd~kind": { value: { "a/b": true }, lock: true } })])!;
		assert.deepEqual(
			got.problems.map(({ at }) => at),
			["/kinds/acme~1odd~0kind/value", "/kinds/acme~1odd~0kind/lock"],
		);
		const field = merged({ ...SWITCH, kind: odd.kind }, [layer("pi", { [odd.kind]: { value: { "a/b": true } } })])!;
		assert.deepEqual(
			field.problems.map(({ at }) => at),
			["/kinds/acme~1odd~0kind/value/a~1b"],
		);
	});

	it("are problems on a kind that takes none, and under an interface's key", () => {
		const plain = merged(PLAIN, [layer("pi", { "acme.plain": { value: { user: true }, lock: true } })])!;
		assert.deepEqual(
			plain.problems.map(({ at }) => at),
			["/kinds/acme.plain/value", "/kinds/acme.plain/lock"],
		);
		assert.equal(plain.values.size, 0);
		const facts = { ...SWITCH, implements: "acme.switches" as KindName };
		const shared = merged(facts, [layer("pi", { "acme.switches": { value: { user: true } } })])!;
		assert.deepEqual(
			shared.problems.map(({ at }) => at),
			["/kinds/acme.switches/value"],
		);
		assert.equal(shared.values.size, 0);
	});

	it("name nothing when no entry names the kind", () => {
		assert.equal(merged(SWITCH, [layer("pi", { other: { value: { user: true } } })]), undefined);
	});
});

describe("a lock", () => {
	it("is the strongest locking layer's, over every field of a whole-switch kind", () => {
		const got = merged(SWITCH, [
			layer("pi", { "acme.switch": { value: { user: false }, lock: true } }),
			layer("admin", { "acme.switch": { lock: true } }),
		])!;
		assert.deepEqual(got.lock, { by: "admin", fields: ["user", "project"] });
	});

	it("names the fields the files set on a kind withholding nothing, every field with no value", () => {
		const some = merged(BACKUPISH, [
			layer("admin", { "acme.backupish": { value: { enabled: false }, lock: true } }),
		])!;
		assert.deepEqual(some.lock, { by: "admin", fields: ["enabled"] });
		const bare = merged(BACKUPISH, [layer("admin", { "acme.backupish": { lock: true } })])!;
		assert.deepEqual(bare.lock, { by: "admin", fields: ["enabled", "tools"] });
	});

	it("names an invalid field the files set: frozen while it holds (its pusher judges whether it fails the lock)", () => {
		const got = merged(BACKUPISH, [layer("pi", { "acme.backupish": { value: { tools: ["rm"] }, lock: true } })])!;
		assert.deepEqual(got.lock, { by: "pi", fields: ["tools"] });
		assert.equal(got.values.size, 0);
	});

	it("is a problem on a kind that takes values but no lock; its values apply", () => {
		const got = merged(DEFAULTS, [layer("pi", { "acme.defaults": { value: { user: true }, lock: true } })])!;
		assert.equal(got.lock, undefined);
		assert.deepEqual(
			got.problems.map(({ at }) => at),
			["/kinds/acme.defaults/lock"],
		);
		assert.deepEqual(got.values.get("user"), { value: true, by: "pi" });
	});
});

describe("the compile", () => {
	it("merges a kind's values and lock beside its restrictions, keeping an unchanged kind's object", () => {
		const layers = (user: boolean) => [
			layer("pi", {
				"acme.switch": { value: { user }, lock: true },
				"acme.backupish": { value: { enabled: true } },
			}),
		];
		const first = compilePolicy(layers(true), AT);
		const policy = first.of(SWITCH)!;
		assert.deepEqual(policy.values.get("user"), { value: true, by: "pi" });
		assert.deepEqual(policy.lock, { by: "pi", fields: ["user", "project"] });
		assert.equal(policy.make.rule, "kind", "nothing restricted");
		const backup = first.of(BACKUPISH);
		const second = compilePolicy(layers(false), { ...AT, generation: 2 }, first);
		assert.notEqual(second.of(SWITCH), policy, "a changed value: a new object");
		assert.equal(second.of(BACKUPISH), backup, "an unchanged kind keeps its object");
	});
});
