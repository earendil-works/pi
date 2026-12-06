// Kinds (`kind.ts`, target §3): `defineThing` makes one Chord contract of the kind's members and ticks (with their
// labels and what they give, and `name` on every reference), its things data with the defaults (ticks for all and
// Admin's, made by its plugin, no `make`, not overriding, an empty input), each tick's reach and its rung table
// (`make` and `atLeast` checked: a rung's ticks closed, an interface's rungs its own); the declaration policy Chord
// can't know refuses a tick giving one of a narrower audience, a default tick not for its party, a missing label, a `/`
// or `@` in a kind's or tick's name, and a declared `name`; the types keep literal `gives` (refused forms reach
// `defineThing`'s callers); `Kind.evolve` makes the next version: the contract's edits, the things data carried and
// overridden (typed by the next version's ticks, a new input its type), the next kind checked by the same policy;
// `name` stays on every reference: no declaration or edit gives, removes, retypes or shadows it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memberNames, method, num, obj, oneOf, plugin, str, tickMapping, ticksOf } from "@earendil-works/p4/v1";
import { evolveInterface } from "../interface.ts";
import type { ThingKind } from "../kind.ts";

const testNames = plugin("test");

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A kind with a tick for each audience, one giving another, and one that gives no member. */
const Board = testNames.thing("board", {
	version: 1,
	state: { title: str() },
	methods: { doRead: method(), doWrite: method(), doBash: method() },
	ticks: {
		read: { label: label("read"), gives: ["title", "doRead"] },
		write: { label: label("write"), gives: ["doWrite", "read"] },
		bash: { label: label("bash"), for: "agents", gives: ["doBash"] },
		look: { label: label("look"), for: "people" },
	},
	defaultTicks: { everyone: ["read"], agents: ["read", "bash"], guests: ["read"] },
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

	it("carries its things data with the defaults: ticks for all and Admin's, made by its plugin, not overriding", () => {
		const { info } = Board;
		assert.deepEqual(info.for, { read: "all", write: "all", bash: "agents", look: "people" });
		assert.deepEqual(
			[info.makers, info.make, info.override, info.seed, info.contract],
			["plugin", undefined, false, undefined, Board.contract],
		);
		assert.deepEqual(info.defaultTicks, { everyone: ["read"], agents: ["read", "bash"], guests: ["read"] });
		assert.deepEqual(info.input, obj({}));
	});

	it("refuses a tick giving one of a narrower audience, a default tick not for its party, a missing label", () => {
		const declare = (ticks: object, defaultTicks: object = {}) =>
			// A JavaScript caller past the types: the policy holds at runtime too.
			testNames.thing("x", { version: 1, methods: { doIt: method() }, ticks, defaultTicks } as never);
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
			/defaultTicks.everyone: "bash" is no tick for everyone/,
		);
		assert.throws(
			() => declare({ look: { label: label("look"), for: "people" } }, { agents: ["look"] }),
			/defaultTicks.agents: "look" is no tick for agents/,
		);
		assert.throws(
			() => declare({ look: { label: label("look"), for: "people" } }, { guests: ["nothing"] }),
			/defaultTicks.guests: "nothing" is no tick for guests/,
		);
		assert.throws(() => declare({ run: { gives: ["doIt"] } }), /a tick needs a label/);
	});

	it("refuses a `/` or `@` in a tick's name, and a declared `name`", () => {
		const ticks = { run: { label: label("run") } };
		assert.throws(
			() => testNames.thing("x", { version: 1, ticks: { "@make": { label: label("make") } } }),
			/may hold no "\/" or "@"/,
		);
		assert.throws(
			// A JavaScript caller past the types (`name` is `never` in a declaration's state).
			() => testNames.thing("x", { version: 1, state: { name: str() }, ticks } as never),
			/"name" is on every reference, not declared/,
		);
	});

	it("keeps literal `gives` in the types: a widened or optional `gives` is refused by `defineThing`", () => {
		// Type tests only: never called.
		const typed = () => {
			const gives: readonly ("doRead" | "doWrite")[] = ["doRead"];
			testNames.thing("typed", {
				version: 1,
				methods: { doRead: method(), doWrite: method() },
				// @ts-expect-error a widened array: the types cannot say which members it gives
				ticks: { read: { label: label("read"), gives } },
			});
			testNames.thing("typed", {
				version: 1,
				methods: { doRead: method() },
				// @ts-expect-error a tick giving a member the kind lacks
				ticks: { read: { label: label("read"), gives: ["doNothing"] } },
			});
			testNames.thing("typed", {
				version: 1,
				methods: { doRead: method() },
				ticks: { read: { label: label("read"), gives: ["doRead"] } },
				// @ts-expect-error a default tick the kind lacks
				defaultTicks: { everyone: ["write"] },
			});
			testNames.thing("typed", {
				version: 1,
				methods: { doRead: method() },
				// @ts-expect-error a tick without a label
				ticks: { read: { gives: ["doRead"] } },
			});
			testNames.thing("typed", {
				version: 1,
				// @ts-expect-error a tick giving `name`, which is on every reference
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
			defaultTicks: { everyone: ["read", "draw"] },
			makers: "anyone",
		});
		assert.equal(next.contract.version, 2);
		assert.deepEqual(next.info.for, { bash: "agents", draw: "people", read: "all", view: "people", write: "all" });
		assert.equal(next.info.makers, "anyone");
		assert.deepEqual(next.info.defaultTicks, { everyone: ["read", "draw"] });
		// A renamed tick is read under its new name at the old version.
		assert.deepEqual(tickMapping(next.contract, 1)?.get("look"), ["view"]);
	});

	it("keeps `name` through every unrelated edit", () => {
		const next = Board.evolve((e) => e.addState("color", str()).removeState("title").renameTick("look", "view"));
		assert.deepEqual(memberNames(next.contract).state.toSorted(), ["color", "name"]);
		assert.ok(ticksOf(next.contract).every(({ gives }) => !gives.includes("name")));
	});

	it("refuses an edit that removes, retypes, shadows or gives `name`: in the types, and on the final contract", () => {
		assert.throws(
			// @ts-expect-error removing `name`
			() => Board.evolve((e) => e.removeState("name")),
			/"name" is on every reference: no edit removes it/,
		);
		// A method shadowing it: Chord refuses a second member of a name.
		// @ts-expect-error a method shadowing `name`
		assert.throws(() => Board.evolve((e) => e.addMethod("name", obj({}), obj({}))), /already declared/);
		// A tick giving it: Chord refuses that a member's being given changes; a new base's declaration is refused
		// here.
		assert.throws(
			// @ts-expect-error a tick giving `name`
			() => Board.evolve((e) => e.addTick("rename", { label: label("rename"), gives: ["name"] })),
			/"name"/,
		);
		assert.throws(
			// A JavaScript caller past the types.
			() =>
				testNames.thing("x", { version: 1, ticks: { read: { label: label("read"), gives: ["name"] } } } as never),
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

	it("types its data by the next version: `defaultTicks` and `for` by its ticks, a new `input` as the next kind's", () => {
		const next = Board.evolve((e) => e, { input: obj({ text: str() }) });
		const input: NonNullable<(typeof next)["~input"]> = { text: "a" };
		assert.deepEqual(next.info.input, obj({ text: str() }));
		assert.deepEqual(input, { text: "a" });
		// Type tests only: never called.
		const typed = () => {
			// @ts-expect-error a default tick the next version lacks
			Board.evolve((e) => e.removeTick("look"), { defaultTicks: { everyone: ["look"] } });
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

	it("is checked by the declaration policy: a default tick not for its party is refused", () => {
		assert.throws(
			() =>
				Board.evolve((e) => e.addTick("cook", { label: label("cook") }), {
					for: { cook: "agents" },
					defaultTicks: { everyone: ["cook"] },
				}),
			/defaultTicks.everyone: "cook" is no tick for everyone/,
		);
	});
});

/** The device interface's first version: a plain status, Use for people, Work for agents giving `exec`. */
const DeviceV1 = testNames.interface("device", {
	version: 1,
	state: { status: oneOf("ready", "unavailable") },
	methods: { exec: method(obj({ command: str() }), obj({ output: str() })) },
	ticks: {
		use: { label: label("use"), for: "people" },
		work: { label: label("work"), for: "agents", gives: ["exec"] },
	},
	defaultTicks: { everyone: ["use"], agents: ["work"] },
});

/** Its second version: the status an object, a new `info`, Work renamed Run. */
const DeviceV2 = evolveInterface(
	DeviceV1,
	(e) =>
		e
			.state("status", obj({ kind: oneOf("ready", "unavailable") }))
			.addState("info", str())
			.renameTick("work", "run"),
	{ 1: { state: { status: (now: { kind: "ready" | "unavailable" }) => now.kind } } },
);

/** Its third version: `exec` takes a folder too. */
const DeviceV3 = evolveInterface(DeviceV2, (e) => e.args("exec", obj({ command: str(), folder: str() })), {
	2: { methods: { exec: { args: (old: { command: string }) => ({ ...old, folder: "/" }) } } },
});

/** A kind implementing the device interface: its address, Edit giving `setAddress`, and the interface's Use. */
const Box = testNames.thing("box", {
	implements: DeviceV1,
	version: 1,
	makers: "people",
	state: { address: str() },
	methods: { setAddress: method(obj({ address: str() })) },
	ticks: { edit: { label: label("edit"), for: "people", gives: ["address", "setAddress", "use"] } },
	defaultTicks: { everyone: ["edit"] },
});

describe("a kind implementing an interface", () => {
	it("has the interface's members and ticks merged into its contract, with their audiences and default ticks", () => {
		assert.deepEqual(memberNames(Box.contract).state.toSorted(), ["address", "name", "status"]);
		assert.deepEqual(memberNames(Box.contract).methods.toSorted(), ["exec", "setAddress"]);
		assert.deepEqual(
			ticksOf(Box.contract).map(({ name }) => name),
			["edit", "use", "work"],
		);
		assert.deepEqual(Box.info.for, { use: "people", work: "agents", edit: "people" });
		assert.deepEqual(Box.info.defaultTicks, { everyone: ["use", "edit"], agents: ["work"] });
		assert.equal(Box.info.interface, DeviceV1);
		assert.deepEqual(Box.info.versions, [
			{ contract: Box.contract, implements: DeviceV1.identity, changes: new Set() },
		]);
		// A kind that implements none has a chain of its own contracts too.
		assert.deepEqual(Board.info.versions, [{ contract: Board.contract, implements: undefined, changes: new Set() }]);
	});

	it("is a `ThingKind` as consumers take any kind (Astra)", () => {
		const any: ThingKind[] = [Box, Board];
		assert.deepEqual(
			any.map(({ name }) => name),
			["test.box", "test.board"],
		);
	});

	it("reuses no inherited name, in the types and at declaration", () => {
		const declare = (more: object) =>
			// A JavaScript caller past the types.
			testNames.thing("x", { implements: DeviceV1, version: 1, ticks: {}, ...more } as never);
		assert.throws(() => declare({ state: { status: str() } }), /"status" is its interface's, not declared again/);
		assert.throws(() => declare({ methods: { exec: method() } }), /"exec" is its interface's/);
		assert.throws(() => declare({ ticks: { use: { label: label("use") } } }), /"use" is its interface's/);
		assert.throws(() => declare({ state: { work: str() } }), /"work" is its interface's/);
		// Type tests only: never called.
		const typed = () => {
			testNames.thing("typed", {
				implements: DeviceV1,
				version: 1,
				// @ts-expect-error the interface's state member
				state: { status: str() },
				ticks: {},
			});
			testNames.thing("typed", {
				implements: DeviceV1,
				version: 1,
				// @ts-expect-error the interface's tick
				ticks: { use: { label: label("use") } },
			});
		};
		void typed;
	});

	it("keeps a plain interface member plain: no tick of its own gives it, in the types and at declaration", () => {
		assert.throws(
			() =>
				testNames.thing("x", {
					implements: DeviceV1,
					version: 1,
					// @ts-expect-error a kind tick giving the plain `status`
					ticks: { see: { label: label("see"), gives: ["status"] } },
				}),
			/test.x.ticks.see: gives "status", a plain member of its interface: it stays plain/,
		);
		// A given member, and an interface tick ("Edit includes Use"), are the kind's own choice.
		const Edits = testNames.thing("y", {
			implements: DeviceV1,
			version: 1,
			ticks: { admin: { label: label("admin"), for: "agents", gives: ["exec", "work"] } },
		});
		assert.deepEqual(ticksOf(Edits.contract).find(({ name }) => name === "admin")?.gives, ["exec", "work"]);
		// The audience over the closure applies as for every kind: an `all` tick gives no agents-only one.
		assert.throws(
			() =>
				testNames.thing("z", {
					implements: DeviceV1,
					version: 1,
					ticks: { admin: { label: label("admin"), gives: ["work"] } },
				}),
			/test.z.ticks.admin: gives "work", which is not for all/,
		);
	});

	it("declares default ticks only for its own ticks: the interface's come with it", () => {
		assert.throws(
			() =>
				testNames.thing("x", {
					implements: DeviceV1,
					version: 1,
					ticks: { edit: { label: label("edit"), for: "people" } },
					// @ts-expect-error the interface's tick
					defaultTicks: { everyone: ["use"] },
				}),
			/test.x.defaultTicks: "use" is its interface's tick/,
		);
	});
});

describe("a kind implementing an interface, its next version (`Kind.evolve`)", () => {
	it("never touches the interface's part by its own edits, in the types and at runtime", () => {
		assert.throws(
			// @ts-expect-error retyping an inherited member
			() => Box.evolve((e) => e.state("status", str())),
			/test.box: "status" is its interface's: only an implements step changes it \(state\)/,
		);
		assert.throws(
			// @ts-expect-error removing an inherited method
			() => Box.evolve((e) => e.removeMethod("exec")),
			/"exec" is its interface's/,
		);
		assert.throws(
			// @ts-expect-error renaming an inherited tick
			() => Box.evolve((e) => e.renameTick("work", "labour")),
			/"work" is its interface's/,
		);
		// A label-only `changeTick` leaves no trace in Chord's types: refused at declaration.
		assert.throws(() => Box.evolve((e) => e.changeTick("use", { label: label("x") })), /"use" is its interface's/);
		assert.throws(
			// @ts-expect-error changing what an inherited tick gives
			() => Box.evolve((e) => e.changeTick("work", { gives: [] })),
			/"work" is its interface's/,
		);
		const Pinged = testNames.interface("pinged", { version: 1, events: { ping: num() }, ticks: {} });
		const Listener = testNames.thing("listener", { implements: Pinged, version: 1, ticks: {} });
		assert.throws(
			// @ts-expect-error removing an inherited event
			() => Listener.evolve((e) => e.removeEvent("ping")),
			/"ping" is its interface's/,
		);
		assert.throws(
			// @ts-expect-error the admission is the things layer's
			() => Box.evolve((e) => e.admission(obj({ x: str() }))),
			/admission is not a function/,
		);
		// Its own members and ticks are its own to edit.
		const next = Box.evolve((e) =>
			e.addState("label", str()).changeTick("edit", { gives: ["address", "setAddress"] }),
		);
		assert.deepEqual(
			next.info.versions.map(({ implements: of }) => of?.version),
			[1, 1],
		);
		assert.equal(next.info.interface, DeviceV1);
		assert.deepEqual(next.info.defaultTicks, { everyone: ["use", "edit"], agents: ["work"] });
	});

	it("declares default ticks and `for` only for its own ticks on every version, in the types and at declaration (Astra, Opus)", () => {
		assert.throws(
			// @ts-expect-error an interface tick among its own default ticks
			() => Box.evolve((e) => e, { defaultTicks: { everyone: ["use", "edit"] } }),
			/test.box.defaultTicks: "use" is its interface's tick: its default ticks come with it/,
		);
		assert.throws(
			// @ts-expect-error whom an interface tick is for
			() => Box.evolve((e) => e, { for: { work: "all" } }),
			/test.box.for: "work" is its interface's tick: whom it is for comes with it/,
		);
		assert.throws(
			// @ts-expect-error the next interface version's tick
			() => Box.evolve((e) => e, { implements: DeviceV2, defaultTicks: { agents: ["run"] } }),
			/test.box.defaultTicks: "run" is its interface's tick/,
		);
		assert.deepEqual(Box.evolve((e) => e, { defaultTicks: { everyone: [] } }).info.defaultTicks, {
			everyone: ["use"],
			agents: ["work"],
		});
	});

	it("rewrites its own tick giving an interface tick the step renames, as Chord does (Astra)", () => {
		const Reader = testNames.interface("reader", {
			version: 1,
			state: { book: str() },
			ticks: { read: { label: label("read"), gives: ["book"] } },
		});
		const Author = testNames.thing("author", {
			implements: Reader,
			version: 1,
			ticks: { edit: { label: label("edit"), gives: ["read"] } },
		});
		const next = Author.evolve((e) => e, {
			implements: evolveInterface(Reader, (e) => e.renameTick("read", "view")),
		});
		assert.deepEqual(ticksOf(next.contract).find(({ name }) => name === "edit")?.gives, ["view"]);
	});

	it("keeps a member the implements step adds plain: its own edit in that version may not give it (Opus)", () => {
		// Chord refuses an existing plain member given later (a new base); a member the step adds is the things layer's.
		assert.throws(
			() =>
				Box.evolve((e) => e.changeTick("edit", { gives: ["address", "setAddress", "info"] }), {
					implements: DeviceV2,
				}),
			/test.box.ticks.edit: gives "info", a plain member of its interface: it stays plain/,
		);
	});

	it("moves to a later interface version in its own version: the step replayed, then its own edits", () => {
		const next = Box.evolve((e) => e.addState("label", str()), { implements: DeviceV2 });
		assert.equal(next.contract.version, 2);
		assert.deepEqual(memberNames(next.contract).state.toSorted(), ["address", "info", "label", "name", "status"]);
		assert.deepEqual(
			ticksOf(next.contract).map(({ name, gives }) => [name, [...gives]]),
			[
				["edit", ["address", "setAddress", "use"]],
				["run", ["exec"]],
				["use", []],
			],
		);
		assert.deepEqual(next.info.for, { edit: "people", run: "agents", use: "people" });
		assert.deepEqual(next.info.defaultTicks, { everyone: ["use", "edit"], agents: ["run"] });
		assert.deepEqual(
			next.info.versions.map(({ contract, implements: of }) => [contract.version, of?.version]),
			[
				[1, 1],
				[2, 2],
			],
		);
		assert.equal(next.info.versions[0]?.contract, Box.contract);
		assert.deepEqual(tickMapping(next.contract, 1)?.get("work"), ["run"]);
		// What the version changed: the interface step's and its own edits'.
		assert.deepEqual([...(next.info.versions[1]?.changes ?? [])].sort(), [
			"info:state",
			"label:state",
			"status:state",
		]);
		// Its own edit is typed against the contract after the step: `info` and `run` are there.
		const typed = () =>
			Box.evolve((e) => e.changeTick("edit", { gives: ["address", "use", "run"] }), { implements: DeviceV2 });
		void typed;
	});

	it("skips versions: each step applied in turn, in one version of its own", () => {
		const next = Box.evolve((e) => e, { implements: DeviceV3 });
		assert.equal(next.contract.version, 2);
		assert.deepEqual(memberNames(next.contract).state.toSorted(), ["address", "info", "name", "status"]);
		assert.deepEqual(next.info.versions.at(-1)?.implements, DeviceV3.identity);
		const again = next.evolve((e) => e.addState("label", str()));
		assert.deepEqual(
			again.info.versions.map(({ implements: of }) => of?.version),
			[1, 3, 3],
		);
	});

	it("refuses another interface, an earlier version, and adopting one at all", () => {
		const Other = testNames.interface("other", { version: 1, ticks: { use: { label: label("use") } } });
		assert.throws(
			// @ts-expect-error another interface
			() => Box.evolve((e) => e, { implements: Other }),
			/test.box implements test.device; evolve replays its steps only: use a new kind name to implement test.other/,
		);
		const atV2 = Box.evolve((e) => e, { implements: DeviceV2 });
		assert.throws(
			// @ts-expect-error an earlier version
			() => atV2.evolve((e) => e, { implements: DeviceV1 }),
			/implements test.device v1, not after v2/,
		);
		assert.throws(
			// @ts-expect-error a kind that implements none
			() => Board.evolve((e) => e, { implements: DeviceV1 }),
			/test.board: implements no interface, so evolve has no interface steps to replay/,
		);
	});

	it("refuses an interface step adding a name of the kind's own: the kind renames its own first", () => {
		const Info = testNames.thing("info", {
			implements: DeviceV1,
			version: 1,
			state: { info: str() },
			ticks: {},
		});
		assert.throws(
			() => Info.evolve((e) => e, { implements: DeviceV2 }),
			/test.info: test.device v2 adds "info", a name of its own: rename its own first/,
		);
		const renamed = Info.evolve((e) => e.removeState("info").addState("details", str()));
		assert.equal(renamed.evolve((e) => e, { implements: DeviceV2 }).contract.version, 3);
	});

	it("refuses an interface version of another history: a copy whose earlier versions differ (Astra)", () => {
		const Aged = testNames.interface("aged", { version: 1, state: { age: num() }, ticks: {} });
		const Kept = testNames.thing("kept", { implements: Aged, version: 1, ticks: {} });
		// A copy whose version 1 declares `age` otherwise: its next version is of another history.
		const Fork = testNames.interface("aged", { version: 1, state: { age: str() }, ticks: {} });
		assert.throws(
			() => Kept.evolve((e) => e, { implements: evolveInterface(Fork, (e) => e.addState("extra", num())) }),
			/test.kept: its version 1 implemented test.aged v1, which test.aged v2's history declares otherwise/,
		);
		// Two histories meeting at an identical version 2: version 1's mappings would be the other history's.
		const Real2 = evolveInterface(Aged, (e) => e.state("age", str()), { 1: { state: { age: Number } } });
		const Other = testNames.interface("aged", { version: 1, state: { age: oneOf("yes", "no") }, ticks: {} });
		const Other2 = evolveInterface(Other, (e) => e.state("age", str()), {
			1: { state: { age: (now: string) => (now === "yes" ? "yes" : "no") } },
		});
		assert.deepEqual(Real2.identity, Other2.identity);
		const atReal2 = Kept.evolve((e) => e, { implements: Real2 });
		assert.throws(
			() => atReal2.evolve((e) => e, { implements: evolveInterface(Other2, (e) => e.addState("extra", num())) }),
			/test.kept: its version 1 implemented test.aged v1, which test.aged v3's history declares otherwise/,
		);
	});
});

describe("a kind's rungs and making", () => {
	/** A kind with a rung per tick, one without, and a make for people at Editor. */
	const Poll = testNames.thing("poll", {
		version: 1,
		make: { atLeast: "editor", for: "people" },
		methods: { doVote: method(), doClose: method() },
		ticks: {
			read: { label: label("read"), atLeast: "viewer" },
			vote: { label: label("vote"), atLeast: "participant", gives: ["read", "doVote"] },
			close: { label: label("close"), atLeast: "editor", gives: ["vote", "doClose"] },
			export: { label: label("export") },
		},
	});

	it("keeps each tick's reach, Admin's without `atLeast`, and its rung table", () => {
		assert.deepEqual(Poll.info.atLeast, {
			read: { people: { rung: "viewer", roles: [] }, agents: { rung: "viewer", roles: [] } },
			vote: { people: { rung: "participant", roles: [] }, agents: { rung: "participant", roles: [] } },
			close: { people: { rung: "editor", roles: [] }, agents: { rung: "editor", roles: [] } },
			export: { people: { rung: "admin", roles: [] }, agents: { rung: "admin", roles: [] } },
		});
		assert.deepEqual([...Poll.info.table.rungs.people.participant].sort(), ["read", "vote"]);
		assert.deepEqual([...Poll.info.table.rungs.agents.admin].sort(), ["close", "export", "read", "vote"]);
	});

	it("keeps who may make one, `for` filled in; none without `make`", () => {
		assert.deepEqual(Poll.info.make, { atLeast: { people: "editor", agents: "editor" }, for: "people" });
		const Open = testNames.thing("open", { version: 1, make: { atLeast: "participant" }, ticks: {} });
		assert.deepEqual(Open.info.make, { atLeast: { people: "participant", agents: "participant" }, for: "all" });
		const Tuned = testNames.thing("tuned", {
			version: 1,
			make: { atLeast: { people: "editor", agents: "admin" } },
			ticks: {},
		});
		assert.deepEqual(Tuned.info.make, { atLeast: { people: "editor", agents: "admin" }, for: "all" });
		assert.equal(Board.info.make, undefined);
	});

	it("refuses a make whose `atLeast` is no rung, and a tick giving one at a higher rung", () => {
		assert.throws(
			() => testNames.thing("x", { version: 1, make: { atLeast: ["editor"] }, ticks: {} } as never),
			/test.x.make: atLeast names \["editor"\], no rung/,
		);
		assert.throws(
			() =>
				testNames.thing("w", {
					version: 1,
					make: { atLeast: { people: "editor", agents: "admin" }, for: "people" },
					ticks: {},
				}),
			/test.w.make: for people only, so its atLeast is one for both/,
		);
		assert.throws(
			() =>
				testNames.thing("y", {
					version: 1,
					ticks: {
						read: { label: label("read"), atLeast: "viewer", gives: ["export"] },
						export: { label: label("export") },
					},
				}),
			/test.y.ticks.read: at viewer for people, gives "export", which is at admin: a rung's ticks are closed/,
		);
	});

	it("carries each tick's reach to its next version, renamed and split; a new tick Admin's unless `atLeast` says", () => {
		const next = Poll.evolve(
			(e) =>
				e
					.renameTick("vote", "cast")
					.addTick("comment", { label: label("comment"), gives: ["read"] })
					.addTick("pin", { label: label("pin") }),
			{ atLeast: { comment: "participant" }, make: { atLeast: "participant" } },
		);
		assert.deepEqual(next.info.atLeast, {
			read: { people: { rung: "viewer", roles: [] }, agents: { rung: "viewer", roles: [] } },
			cast: { people: { rung: "participant", roles: [] }, agents: { rung: "participant", roles: [] } },
			close: { people: { rung: "editor", roles: [] }, agents: { rung: "editor", roles: [] } },
			export: { people: { rung: "admin", roles: [] }, agents: { rung: "admin", roles: [] } },
			comment: { people: { rung: "participant", roles: [] }, agents: { rung: "participant", roles: [] } },
			pin: { people: { rung: "admin", roles: [] }, agents: { rung: "admin", roles: [] } },
		});
		assert.deepEqual(next.info.make, { atLeast: { people: "participant", agents: "participant" }, for: "all" });
		assert.deepEqual([...next.info.table.rungs.people.participant].sort(), ["cast", "comment", "read"]);
		// The rule holds on the next version: a lowered tick giving a higher one is refused.
		assert.throws(
			() => Poll.evolve((e) => e, { atLeast: { close: "viewer" } }),
			/test.poll.ticks.close: at viewer for people, gives "vote", which is at participant/,
		);
	});

	it("keeps an interface's rungs in the kind; the kind sets none of them", () => {
		const Rated = testNames.interface("rated", {
			version: 1,
			ticks: { rate: { label: label("rate"), atLeast: "participant" }, see: { label: label("see") } },
		});
		const Dish = testNames.thing("dish", {
			implements: Rated,
			version: 1,
			ticks: { eat: { label: label("eat"), atLeast: "viewer" } },
		});
		assert.deepEqual(Dish.info.atLeast, {
			eat: { people: { rung: "viewer", roles: [] }, agents: { rung: "viewer", roles: [] } },
			rate: { people: { rung: "participant", roles: [] }, agents: { rung: "participant", roles: [] } },
			see: { people: { rung: "admin", roles: [] }, agents: { rung: "admin", roles: [] } },
		});
		assert.throws(
			() => Dish.evolve((e) => e, { atLeast: { rate: "viewer" } } as never),
			/test.dish.atLeast: "rate" is its interface's tick: its rung comes with it/,
		);
	});
});
