// Device policy's compile (`policy-compile.ts`, target §4 "Policy"): a kind's own entry over its interface's within a
// layer, the strictest `make` across layers, an interface's entry binding a kind that declares no `restrict`, entries
// reported where a kind can't be restricted, a seeded kind never restricted, a kind blocked whole when its restriction
// can't apply, a layer that can't be read governing every kind a readable one could, and a kind's merged policy kept by
// identity while it says the same (provenance and problems included), an older compile asked late included.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
// `/v1` first: the things layer's modules import it, and it re-exports them (`messages.ts`, import order).
import "@earendil-works/pi-roam/v1";
import { compilePolicy, type KindPolicy } from "../../src/things/policy-compile.ts";
import { collected } from "../until.ts";
import {
	AT,
	admin,
	DEVICE,
	FOREIGN,
	MACHINE,
	NOTE,
	organization,
	PROVIDER,
	SERVER,
	SIBLING,
	SPACE,
	UNREADABLE,
	VAULT,
} from "./policies.ts";

const next = (generation: number) => ({ ...AT, generation });

describe("merging the layers", () => {
	it("takes a kind's own field over its interface's within a layer, the strictest make across layers", () => {
		const compiled = compilePolicy(
			[
				admin({ "pi.test.connection": { make: "none" }, "pi.test.provider": { make: "kind" } }),
				organization({ "pi.test.provider": { make: "listed" } }),
			],
			AT,
		);
		assert.deepEqual(compiled.of(PROVIDER)?.make, { rule: "listed", by: "organization" });
		assert.equal(compiled.restricts, true);
	});

	it("binds a kind declaring no restrict through its interface's entry, and reports its own entry", () => {
		const compiled = compilePolicy(
			[admin({ "pi.test.connection": { make: "none" }, "acme.provider": { make: "kind" } })],
			AT,
		);
		const policy = compiled.of(FOREIGN)!;
		assert.deepEqual(policy.make, { rule: "none", by: "admin" });
		assert.deepEqual(
			policy.problems.map((p) => [p.layer, p.at, p.why.key]),
			[["admin", "/kinds/acme.provider", "policyNotRestrictable"]],
		);
	});

	it("reports an entry on a workspace kind and applies nothing", () => {
		const policy = compilePolicy([admin({ "pi.test.space": { make: "none" } })], AT).of(SPACE)!;
		assert.equal(policy.make.rule, "kind");
		assert.equal(policy.problems[0]!.why.key, "policyWorkspaceKind");
	});

	it("ignores the Pi's own layer's restrictions", () => {
		const compiled = compilePolicy(
			[{ layer: "pi", label: "pi.json", kinds: { "pi.test.server": { make: "none" } }, unreadable: undefined }],
			AT,
		);
		assert.equal(compiled.of(SERVER), undefined);
		assert.equal(compiled.restricts, false);
	});

	it("never restricts a seeded kind, through its interface or by its own entry, readable or not", () => {
		const readable = compilePolicy(
			[admin({ "pi.environments.machine": { make: "none" }, "pi.test.this-device": { make: "none" } })],
			AT,
		);
		assert.deepEqual(
			readable.of(DEVICE)?.problems.map((p) => p.why.key),
			["policyNotRestrictable"],
			"a seeded kind's own entry is reported, its interface's applies nothing",
		);
		assert.equal(readable.of(DEVICE)?.make.rule, "kind", "the seeded kind isn't restricted through its interface");
		assert.equal(compilePolicy([UNREADABLE], AT).of(DEVICE), undefined, "nor by an unreadable layer");
	});
});

describe("a restriction that can't apply", () => {
	it("blocks a kind whole: allow on a kind without runs, a matcher that won't parse", () => {
		const onProvider = compilePolicy(
			[admin({ "pi.test.provider": { allow: [{ kind: "url", url: "https://a/" }] } })],
			AT,
		);
		assert.equal(onProvider.of(PROVIDER)?.invalid?.by, "admin");
		const bad = compilePolicy([admin({ "pi.test.server": { allow: [{ kind: "url", url: "nope" }] } })], AT);
		assert.equal(bad.of(SERVER)?.invalid?.by, "admin");
		assert.deepEqual(
			bad.problems.map((p) => p.at),
			["/kinds/pi.test.server/allow/0"],
		);
	});

	it("blocks, while a layer can't be read, every kind a readable layer could govern, through an interface too", () => {
		const unreadable = compilePolicy([UNREADABLE], AT);
		assert.equal(unreadable.of(SERVER)?.invalid?.by, "admin");
		assert.equal(unreadable.of(PROVIDER)?.invalid?.by, "admin");
		assert.equal(unreadable.of(FOREIGN)?.invalid?.by, "admin", "a kind bound only through its interface is blocked");
		assert.equal(unreadable.of(MACHINE)?.invalid?.by, "admin", "a machine kind is blocked");
		assert.equal(unreadable.of(VAULT), undefined, "a kind of an interface device policy can't restrict stays open");
		assert.equal(unreadable.of(NOTE), undefined);
		assert.equal(unreadable.restricts, true);
	});
});

describe("an interface device policy can't restrict", () => {
	it("binds none of its kinds: its entry is reported where they register", () => {
		const compiled = compilePolicy([admin({ "pi.test.vaults": { make: "none" } })], AT);
		const policy = compiled.of(VAULT);
		assert.equal(policy?.make.rule, "kind", "an entry on an unrestrictable interface isn't applied");
		assert.deepEqual(
			policy?.problems.map(({ at, why }) => [at, why.key]),
			[["/kinds/pi.test.vaults", "policyNotRestrictable"]],
		);
	});
});

describe("a kind's policy by identity", () => {
	it("keeps an unchanged kind's policy object across compiles, a changed one's new", () => {
		const layers = (rule: "none" | "listed") => [
			admin({
				"pi.test.server": { allow: [{ kind: "url", url: "https://a/" }] },
				"pi.test.provider": { make: rule },
			}),
		];
		const first = compilePolicy(layers("none"), AT);
		const server = first.of(SERVER);
		const provider = first.of(PROVIDER);
		const second = compilePolicy(layers("listed"), next(2), first);
		assert.equal(second.of(SERVER), server);
		assert.notEqual(second.of(PROVIDER), provider);
		assert.equal(second.of(PROVIDER)?.make.rule, "listed");
	});

	it("keeps a kind's policy when only an entry its own field shadows changed", () => {
		const layers = (shadowed: "listed" | "kind") => [
			admin({ "pi.test.connection": { make: shadowed }, "pi.test.provider": { make: "none" } }),
		];
		const first = compilePolicy(layers("listed"), AT);
		const before = first.of(PROVIDER);
		const second = compilePolicy(layers("kind"), next(2), first);
		assert.equal(second.of(PROVIDER), before, "a shadowed entry's change keeps the merged policy's object");
		assert.deepEqual(second.of(PROVIDER)?.make, { rule: "none", by: "admin" });
	});

	it("gives a new policy to a sibling whose interface's entry changed, the overriding kind keeping its own", () => {
		const layers = (shared: "listed" | "none") => [
			admin({ "pi.test.connection": { make: shared }, "pi.test.provider": { make: "listed" } }),
		];
		const first = compilePolicy(layers("listed"), AT);
		const [provider, sibling] = [first.of(PROVIDER), first.of(SIBLING)];
		const second = compilePolicy(layers("none"), next(2), first);
		assert.equal(second.of(PROVIDER), provider);
		assert.notEqual(second.of(SIBLING), sibling, "the sibling's effective policy changed");
		assert.deepEqual(second.of(SIBLING)?.make, { rule: "none", by: "admin" });
	});

	it("tells a change of provenance or of problems apart from an unchanged policy", () => {
		const first = compilePolicy([admin({ "pi.test.provider": { make: "none" } })], AT);
		const before = first.of(PROVIDER);
		const moved = compilePolicy([organization({ "pi.test.provider": { make: "none" } })], next(2), first);
		assert.notEqual(moved.of(PROVIDER), before, "the same rule from another layer is a new policy");
		const foreign = first.of(FOREIGN);
		assert.equal(foreign, undefined);
		const reported = compilePolicy([admin({ "acme.provider": { make: "none" } })], next(3), moved);
		assert.equal(reported.of(FOREIGN)?.problems.length, 1, "a new problem is a new policy");
	});

	it("records only the newest compile's policy when an older compile is asked late", () => {
		const layers = (rule: "none" | "listed") => [admin({ "pi.test.provider": { make: rule } })];
		const first = compilePolicy(layers("none"), AT);
		const second = compilePolicy(layers("listed"), next(2), first);
		const newest = second.of(PROVIDER);
		// The older compile, asked only now, merges its own policy but leaves the newest record alone.
		assert.equal(first.of(PROVIDER)?.make.rule, "none");
		const third = compilePolicy(layers("listed"), next(3), second);
		assert.equal(third.of(PROVIDER), newest, "an older compile asked late overwrote the newest record");
	});

	it("lets go of a kind's records with its facts, and of a compile with its last holder", async () => {
		let facts: typeof PROVIDER | undefined = { ...PROVIDER };
		let compiled: ReturnType<typeof compilePolicy> | undefined = compilePolicy(
			[admin({ "pi.test.provider": { make: "none" } })],
			AT,
		);
		let policy: KindPolicy | undefined = compiled.of(facts);
		assert.ok(policy !== undefined);
		const refs = [new WeakRef(facts), new WeakRef(compiled), new WeakRef(policy)];
		facts = undefined;
		compiled = undefined;
		policy = undefined;
		assert.ok(await collected(refs));
	});
});
