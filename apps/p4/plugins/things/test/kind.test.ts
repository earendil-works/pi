// Kinds (`kind.ts`, target §3): `defineThing` makes one Chord contract of the kind's members and ticks (with their
// labels and what they give, and `name` on every reference), its things data with the defaults (ticks for all, made by
// its plugin, many workspaces, all stacking, an empty input); the declaration policy Chord can't know refuses a tick
// giving one of a narrower audience, a default grant of a tick not for its party, a missing label, a `/` or `@` in a
// kind's or tick's name, and a declared `name`; the types keep literal `gives` (D183's refused forms reach
// `defineThing`'s callers); `Kind.evolve` makes the next version: the contract's edits, the things data carried and
// overridden (typed by the next version's ticks, a new input its type), the next kind checked by the same policy;
// `name` stays on every reference: no declaration or edit gives, removes, retypes or shadows it (D6).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memberNames, method, num, obj, str, tickMapping, ticksOf } from "@earendil-works/p4/v1";
import { defineThing } from "../kind.ts";

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A kind with a tick for each audience, one giving another, and one that gives no member. */
const Board = defineThing("test.board", {
	version: 1,
	state: { title: str() },
	methods: { doRead: method(), doWrite: method(), doBash: method() },
	ticks: {
		read: { label: label("read"), gives: ["title", "doRead"] },
		write: { label: label("write"), gives: ["doWrite", "read"] },
		bash: { label: label("bash"), for: "agents", gives: ["doBash"] },
		look: { label: label("look"), for: "people" },
	},
	defaultGrants: { everyone: ["read"], agents: ["read", "bash"], guests: ["read"] },
});

describe("a kind", () => {
	it("is one remote contract of its members and ticks, with their labels, what they give, and `name`", () => {
		const { contract } = Board;
		assert.deepEqual([contract.name, contract.version], ["test.board", 1]);
		assert.deepEqual(memberNames(contract).state.toSorted(), ["name", "title"]);
		assert.deepEqual(
			ticksOf(contract).map(({ name, label: of, gives }) => [name, of?.key, [...gives].sort()]),
			[
				["bash", "bash", ["doBash"]],
				["look", "look", []],
				["read", "read", ["doRead", "title"]],
				["write", "write", ["doWrite", "read"]],
			],
		);
	});

	it("carries its things data with the defaults: ticks for all, made by its plugin, many workspaces, all stacking", () => {
		const { info } = Board;
		assert.deepEqual(info.for, { read: "all", write: "all", bash: "agents", look: "people" });
		assert.deepEqual(
			[info.makers, info.workspaces, info.stacking, info.one, info.family, info.contract],
			["plugin", "many", "all", undefined, "one", Board.contract],
		);
		assert.deepEqual(info.defaultGrants, { everyone: ["read"], agents: ["read", "bash"], guests: ["read"] });
		assert.deepEqual(info.input, obj({}));
	});

	it("refuses a tick giving one of a narrower audience, a default grant of a tick not for its party, a missing label", () => {
		const declare = (ticks: object, defaultGrants: object = {}) =>
			// A JavaScript caller past the types: the policy holds at runtime too.
			defineThing("test.x", { version: 1, methods: { doIt: method() }, ticks, defaultGrants } as never);
		assert.throws(
			() =>
				declare({ run: { label: label("run"), gives: ["bash"] }, bash: { label: label("bash"), for: "agents" } }),
			/test.x.ticks.run: gives "bash", which is not for all/,
		);
		assert.throws(
			() =>
				declare({
					see: { label: label("see"), for: "people", gives: ["all"] },
					all: { label: label("all"), for: "agents" },
				}),
			/gives "all", which is not for people/,
		);
		assert.throws(
			() => declare({ bash: { label: label("bash"), for: "agents" } }, { everyone: ["bash"] }),
			/defaultGrants.everyone: "bash" is no tick for everyone/,
		);
		assert.throws(
			() => declare({ look: { label: label("look"), for: "people" } }, { agents: ["look"] }),
			/defaultGrants.agents: "look" is no tick for agents/,
		);
		assert.throws(
			() => declare({ look: { label: label("look"), for: "people" } }, { guests: ["nothing"] }),
			/defaultGrants.guests: "nothing" is no tick for guests/,
		);
		assert.throws(() => declare({ run: { gives: ["doIt"] } }), /a tick needs a label/);
	});

	it("refuses a `/` or `@` in a kind's or a tick's name, and a declared `name`", () => {
		const ticks = { run: { label: label("run") } };
		assert.throws(() => defineThing("test/x", { version: 1, ticks }), /may hold no "\/" or "@"/);
		assert.throws(() => defineThing("test.@x", { version: 1, ticks }), /may hold no "\/" or "@"/);
		assert.throws(
			() => defineThing("test.x", { version: 1, ticks: { "@make": { label: label("make") } } }),
			/may hold no "\/" or "@"/,
		);
		assert.throws(
			// A JavaScript caller past the types (`name` is `never` in a declaration's state).
			() => defineThing("test.x", { version: 1, state: { name: str() }, ticks } as never),
			/"name" is on every reference, not declared/,
		);
	});

	it("keeps literal `gives` in the types: a widened or optional `gives` is refused by `defineThing` (D183)", () => {
		// Type tests only: never called.
		const typed = () => {
			const gives: readonly ("doRead" | "doWrite")[] = ["doRead"];
			defineThing("test.typed", {
				version: 1,
				methods: { doRead: method(), doWrite: method() },
				// @ts-expect-error a widened array: the types cannot say which members it gives
				ticks: { read: { label: label("read"), gives } },
			});
			defineThing("test.typed", {
				version: 1,
				methods: { doRead: method() },
				// @ts-expect-error a tick giving a member the kind lacks
				ticks: { read: { label: label("read"), gives: ["doNothing"] } },
			});
			defineThing("test.typed", {
				version: 1,
				methods: { doRead: method() },
				ticks: { read: { label: label("read"), gives: ["doRead"] } },
				// @ts-expect-error a default grant of a tick the kind lacks
				defaultGrants: { everyone: ["write"] },
			});
			defineThing("test.typed", {
				version: 1,
				methods: { doRead: method() },
				// @ts-expect-error a tick without a label
				ticks: { read: { gives: ["doRead"] } },
			});
			defineThing("test.typed", {
				version: 1,
				// @ts-expect-error a tick giving `name`, which is on every reference (D6)
				ticks: { read: { label: label("read"), gives: ["name"] } },
			});
		};
		// Never called: the types are the test.
		void typed;
	});
});

describe("a kind's next version (`Kind.evolve`)", () => {
	it("edits the contract, carries the things data, overrides what `data` says, and maps old ticks", () => {
		const next = Board.evolve((e) => e.renameTick("look", "view").addTick("draw", { label: label("draw") }), {
			for: { draw: "people" },
			defaultGrants: { everyone: ["read", "draw"] },
			makers: "anyone",
		});
		assert.equal(next.contract.version, 2);
		assert.deepEqual(next.info.for, { bash: "agents", draw: "people", read: "all", view: "people", write: "all" });
		assert.deepEqual([next.info.makers, next.info.workspaces], ["anyone", "many"]);
		assert.deepEqual(next.info.defaultGrants, { everyone: ["read", "draw"] });
		// A renamed tick is read under its new name at the old version.
		assert.deepEqual(tickMapping(next.contract, 1)?.get("look"), ["view"]);
	});

	it("keeps `name` through every unrelated edit (D6)", () => {
		const next = Board.evolve((e) => e.addState("color", str()).removeState("title").renameTick("look", "view"));
		assert.deepEqual(memberNames(next.contract).state.toSorted(), ["color", "name"]);
		assert.ok(ticksOf(next.contract).every(({ gives }) => !gives.includes("name")));
	});

	it("refuses an edit that removes, retypes, shadows or gives `name`: in the types, and on the final contract (D6)", () => {
		// @ts-expect-error removing `name`
		assert.throws(() => Board.evolve((e) => e.removeState("name")), /"name" is on every reference \(D6\)/);
		// A method shadowing it: Chord refuses a second member of a name.
		// @ts-expect-error a method shadowing `name`
		assert.throws(() => Board.evolve((e) => e.addMethod("name", obj({}), obj({}))), /already declared/);
		// A tick giving it: Chord refuses that a member's being given changes; a new base's declaration is refused here.
		assert.throws(
			// @ts-expect-error a tick giving `name`
			() => Board.evolve((e) => e.addTick("rename", { label: label("rename"), gives: ["name"] })),
			/"name"/,
		);
		assert.throws(
			// A JavaScript caller past the types.
			() =>
				defineThing("test.x", { version: 1, ticks: { read: { label: label("read"), gives: ["name"] } } } as never),
			/test.x.ticks.read: "name" is on every reference, no tick gives it/,
		);
		// A retype is the types' to refuse (type tests only: never called).
		const typed = () => {
			// @ts-expect-error retyping `name`
			Board.evolve((e) => e.state("name", num()));
			// @ts-expect-error a removed `name` added back as another type
			Board.evolve((e) => e.removeState("name").addState("name", num()));
		};
		// Never called: the types are the test.
		void typed;
	});

	it("types its data by the next version: `defaultGrants` and `for` by its ticks, a new `input` as the next kind's", () => {
		const next = Board.evolve((e) => e, { input: obj({ text: str() }) });
		const input: NonNullable<(typeof next)["~input"]> = { text: "a" };
		assert.deepEqual(next.info.input, obj({ text: str() }));
		assert.deepEqual(input, { text: "a" });
		// Type tests only: never called.
		const typed = () => {
			// @ts-expect-error a default grant of a tick the next version lacks
			Board.evolve((e) => e.removeTick("look"), { defaultGrants: { everyone: ["look"] } });
			// @ts-expect-error `for` of a tick the next version lacks
			Board.evolve((e) => e, { for: { cook: "people" } });
			const wrong: NonNullable<(typeof next)["~input"]> = {
				// @ts-expect-error the next kind's input is its new schema's
				text: 1,
			};
			return wrong;
		};
		// Never called: the types are the test.
		void typed;
	});

	it("is checked by the declaration policy: a default grant of a tick not for its party is refused", () => {
		assert.throws(
			() =>
				Board.evolve((e) => e.addTick("cook", { label: label("cook") }), {
					for: { cook: "agents" },
					defaultGrants: { everyone: ["cook"] },
				}),
			/defaultGrants.everyone: "cook" is no tick for everyone/,
		);
	});
});
