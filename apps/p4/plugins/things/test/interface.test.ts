// Interfaces (`interface.ts`, target §7): `defineInterface` declares an interface's members and ticks (labels, whom each
// is for, what it gives) and their default ticks as one Chord contract that is never served, with the declaration policy
// of ticks (labels, audiences over the closure, default ticks for their party, no `name`, no `/` or `@`); keyed,
// `queries` and ordered members are refused (a kind's contract is remote); its identity is its name, version and
// fingerprint, the contract's with whom each tick is for: two copies of one declaration are one identity, ticks for
// other audiences another one, labels, default ticks and rungs no part of it; `evolveInterface` applies Chord's edits
// (recorded for kinds to replay), updates the declaration data kinds born on it merge (members, ticks with `for` and
// `atLeast` carried through renames and splits, default ticks carried), and checks the step's mappings in the shape of Chord's
// `accepts`: exactly the members changed or removed, a removed method's left out where only kinds can serve it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	int,
	keyed,
	memberNames,
	method,
	obj,
	oneOf,
	ordered,
	plugin,
	queries,
	str,
	tickMapping,
	ticksOf,
	whileFollowed,
} from "@earendil-works/p4/v1";
import { type defineInterface, evolveInterface, historyOf, plainMembers, sameIdentity } from "../interface.ts";
import { kindAccepts } from "../interface-accepts.ts";

const testNames = plugin("test");

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A tick's reach without `atLeast`: Admin's. */
const ADMIN = { people: { rung: "admin", roles: [] }, agents: { rung: "admin", roles: [] } };

const Status = oneOf("ready", "unavailable");
const ExecArgs = obj({ command: str() });
const ExecResult = obj({ output: str() });

/** The device interface's first version: a plain status, Use for people, Work for agents giving `exec`. */
const DeviceV1 = testNames.interface("device", {
	version: 1,
	state: { status: Status },
	methods: { exec: method(ExecArgs, ExecResult) },
	ticks: {
		use: { label: label("use"), for: "people" },
		work: { label: label("work"), for: "agents", gives: ["exec"] },
	},
	defaultTicks: { everyone: ["use"], agents: ["work"] },
});

describe("an interface", () => {
	it("is one Chord contract of its members, ticks and `name`, with its data and identity", () => {
		const { contract, data, identity } = DeviceV1;
		assert.deepEqual([contract.name, contract.version], ["test.device", 1]);
		assert.deepEqual(memberNames(contract).state.toSorted(), ["name", "status"]);
		assert.deepEqual(
			ticksOf(contract).map(({ name, gives }) => [name, [...gives]]),
			[
				["use", []],
				["work", ["exec"]],
			],
		);
		assert.deepEqual(Object.keys(data.state), ["status"]);
		assert.deepEqual(data.ticks.use, { label: label("use"), for: "people", atLeast: ADMIN, gives: [] });
		assert.deepEqual(data.ticks.work?.for, "agents");
		assert.deepEqual(data.defaultTicks, { everyone: ["use"], agents: ["work"] });
		assert.deepEqual([identity.name, identity.version], ["test.device", 1]);
		assert.deepEqual([...plainMembers(data)], ["status"]);
		assert.equal(DeviceV1.step, undefined);
	});

	it("is one identity across copies of its declaration; another tick audience is another identity, a label none", () => {
		const declare = (work: "agents" | "all", workLabel = "work") =>
			testNames.interface("device", {
				version: 1,
				state: { status: Status },
				methods: { exec: method(ExecArgs, ExecResult) },
				ticks: {
					use: { label: label("use"), for: "people" },
					work: { label: label(workLabel), for: work, gives: ["exec"] },
				},
			});
		assert.ok(sameIdentity(declare("agents").identity, DeviceV1.identity));
		assert.ok(sameIdentity(declare("agents", "run").identity, DeviceV1.identity));
		const other = declare("all");
		// The same wire shape: Chord's fingerprint agrees; whom a tick is for tells the identities apart.
		assert.equal(other.contract.fingerprint, DeviceV1.contract.fingerprint);
		assert.notEqual(other.identity.fingerprint, DeviceV1.identity.fingerprint);
	});

	it("refuses keyed, `queries` and ordered members: they exist only in local contracts", () => {
		const declare = (state: object) =>
			// A JavaScript caller past the types (an interface's state holds schemas only).
			testNames.interface("x", { version: 1, state, ticks: { use: { label: label("use") } } } as never);
		assert.throws(() => declare({ notes: keyed(str()) }));
		assert.throws(() => declare({ rows: queries(obj({ id: str() }), { one: obj({ id: str() }) }) }));
		assert.throws(() => declare({ rows: ordered(obj({ id: str() }), { key: ["id"] }) }));
		// The types: an interface's state holds schemas only.
		// @ts-expect-error a keyed member
		const state: NonNullable<Parameters<typeof defineInterface>[1]["state"]> = { notes: keyed(str()) };
		void state;
	});

	it("keeps the declaration policy of ticks: labels, audiences over the closure, default ticks, `name`, names", () => {
		const declare = (ticks: object, defaultTicks: object = {}, state: object = {}) =>
			// A JavaScript caller past the types: the policy holds at runtime too.
			testNames.interface("x", { version: 1, methods: { doIt: method() }, state, ticks, defaultTicks } as never);
		assert.throws(
			() =>
				declare({ run: { label: label("run"), gives: ["bash"] }, bash: { label: label("bash"), for: "agents" } }),
			/test.x v1.ticks.run: gives "bash", which is not for all/,
		);
		assert.throws(
			() => declare({ look: { label: label("look"), for: "people" } }, { agents: ["look"] }),
			/defaultTicks.agents: "look" is no tick for agents/,
		);
		assert.throws(() => declare({ run: { gives: ["doIt"] } }), /a tick needs a label/);
		assert.throws(() => declare({ "@run": { label: label("run") } }), /may hold no "\/" or "@"/);
		assert.throws(
			() => declare({ run: { label: label("run") } }, {}, { name: str() }),
			/"name" is on every reference/,
		);
	});
});

describe("an interface's next version (`evolveInterface`)", () => {
	const DeviceV2 = evolveInterface(
		DeviceV1,
		(e) =>
			e
				.state("status", obj({ kind: Status }))
				.addState("info", str())
				.renameTick("work", "run"),
		{ 1: { state: { status: (now: { kind: "ready" | "unavailable" }) => now.kind } } },
	);

	it("applies Chord's edits, records them, and updates the data kinds born on it merge", () => {
		assert.equal(DeviceV2.version, 2);
		assert.equal(DeviceV2.step?.previous, DeviceV1);
		assert.deepEqual(
			DeviceV2.step?.ops.map(([edit]) => edit),
			["state", "addState", "renameTick"],
		);
		assert.deepEqual([...(DeviceV2.step?.changes ?? [])].sort(), ["info:state", "status:state"]);
		assert.deepEqual(Object.keys(DeviceV2.data.state).sort(), ["info", "status"]);
		// The renamed tick keeps whom it is for, and the default ticks follow it.
		assert.deepEqual(DeviceV2.data.ticks.run, {
			label: label("work"),
			for: "agents",
			atLeast: ADMIN,
			gives: ["exec"],
		});
		assert.deepEqual(DeviceV2.data.defaultTicks, { everyone: ["use"], agents: ["run"], guests: undefined });
		assert.deepEqual(tickMapping(DeviceV2.contract, 1)?.get("work"), ["run"]);
		assert.deepEqual(
			historyOf(DeviceV2).map(({ version }) => version),
			[1, 2],
		);
		assert.notEqual(DeviceV2.identity.fingerprint, DeviceV1.identity.fingerprint);
	});

	it("takes `for` of new ticks and new default ticks from its data", () => {
		const next = evolveInterface(
			DeviceV1,
			(e) => e.addTick("watch", { label: label("watch") }),
			{},
			{
				for: { watch: "people" },
				defaultTicks: { everyone: ["use", "watch"] },
			},
		);
		assert.equal(next.data.ticks.watch?.for, "people");
		assert.deepEqual(next.data.defaultTicks, { everyone: ["use", "watch"] });
		assert.throws(
			() =>
				evolveInterface(
					DeviceV1,
					(e) => e.addTick("watch", { label: label("watch") }),
					{},
					{
						for: { watch: "people" },
						defaultTicks: { agents: ["watch"] },
					},
				),
			/defaultTicks.agents: "watch" is no tick for agents/,
		);
	});

	it("checks its mappings: exactly what the step changed or removed, of the right shape", () => {
		const step = (edit: (e: never) => unknown, mappings: object) =>
			// A JavaScript caller past the types: the shapes hold at runtime.
			evolveInterface(DeviceV1, edit as never, { 1: mappings } as never);
		assert.throws(
			() => step((e: { state: (m: string, s: unknown) => unknown }) => e.state("status", str()), {}),
			/test.device v2 mappings\[1\].state.status: missing mapping/,
		);
		assert.throws(
			() =>
				step((e: { addState: (m: string, s: unknown) => unknown }) => e.addState("info", str()), {
					state: { info: () => "" },
				}),
			/state.info: unnecessary mapping/,
		);
		assert.throws(
			() =>
				step(
					(e: { args: (m: string, s: unknown) => unknown }) => e.args("exec", obj({ command: str(), cwd: str() })),
					{
						methods: { exec: { result: () => ({}) } },
					},
				),
			/methods.exec.args: missing mapping/,
		);
		assert.throws(
			() =>
				step((e: { removeState: (m: string) => unknown }) => e.removeState("status"), {
					state: { status: "nope" },
				}),
			/state.status: expected a function or "refuse"/,
		);
		assert.throws(() => step((e) => e, { cows: {} }), /cows: unknown section/);
		assert.throws(
			() =>
				step(
					(e: { args: (m: string, s: unknown) => unknown }) => e.args("exec", obj({ command: str(), cwd: str() })),
					{ methods: { exec: { args: (old: object) => old, argz: () => ({}) } } },
				),
			/methods.exec.argz: unknown mapping/,
		);
		assert.throws(
			// The step maps only the version before: refused in the types, and at declaration for JavaScript callers.
			// @ts-expect-error a mapping keyed by another version
			() => evolveInterface(DeviceV1, (e) => e.addState("info", str()), { 7: {} }),
			/test.device v2 mappings\[7\]: maps only the version before/,
		);
	});

	it("leaves a removed method's mapping to each kind where its owner can't write it", () => {
		const next = evolveInterface(DeviceV1, (e) => e.removeMethod("exec"));
		assert.deepEqual(Object.keys(next.data.methods), []);
		// Its ticks no longer give it.
		assert.deepEqual(next.data.ticks.work?.gives, []);
		const refused = evolveInterface(DeviceV1, (e) => e.removeMethod("exec"), { 1: { methods: { exec: "refuse" } } });
		assert.equal(refused.step?.mappings.methods?.exec, "refuse");
	});

	it("types a step's mappings by both versions' members: the value types and the members of the version before", () => {
		const Aged = testNames.interface("aged", { version: 1, state: { age: int() }, ticks: {} });
		const right = evolveInterface(Aged, (e) => e.state("age", str()), { 1: { state: { age: Number } } });
		assert.equal(right.version, 2);
		const wrong = () =>
			// @ts-expect-error the old value is a number, not an array of booleans
			evolveInterface(Aged, (e) => e.state("age", str()), { 1: { state: { age: (now: boolean) => [now] } } });
		const nonsense = () =>
			// @ts-expect-error a member the version before doesn't have
			evolveInterface(Aged, (e) => e.state("age", str()), { 1: { state: { age: Number, nonsense: () => 1 } } });
		void [wrong, nonsense];
	});

	it("offers only member and tick edits: no admission, in the types and at runtime (Astra)", () => {
		assert.throws(
			// @ts-expect-error the admission is the things layer's
			() => evolveInterface(DeviceV1, (e) => e.admission(obj({ x: int() }))),
			/admission is not a function/,
		);
	});

	it("types a step's mappings by Chord's `accepts` of the step: followed members by their schema, a needed mapping required (Astra)", () => {
		const Documents = testNames.interface("documents", {
			version: 1,
			state: { count: whileFollowed(int()) },
			ticks: {},
		});
		const wrong = () =>
			// @ts-expect-error a version-1 reader gets a number, not the string
			evolveInterface(Documents, (e) => e.state("count", str()), { 1: { state: { count: (now: string) => now } } });
		const missing = () =>
			// @ts-expect-error the changed member's mapping is needed
			evolveInterface(Documents, (e) => e.state("count", str()));
		void [wrong, missing];
		// Followed on the new side too: the right mapping types, and runs.
		const Counted = evolveInterface(Documents, (e) => e.state("count", whileFollowed(str())), {
			1: { state: { count: (now: string) => Number(now) } },
		});
		const Box = testNames.thing("counted", { implements: Documents, version: 1, ticks: {} });
		const down = kindAccepts(Box.evolve((e) => e, { implements: Counted }).info).accepts[1]!.state!.count as (
			now: string,
		) => number;
		assert.equal(down("3"), 3);
	});

	it("keeps `name` the things layer's: no step edits it, in the types and at declaration (Astra)", () => {
		const Aged = testNames.interface("aged", { version: 1, state: { age: int() }, ticks: {} });
		assert.throws(
			() =>
				// @ts-expect-error retyping `name`, even with a mapping
				evolveInterface(Aged, (e) => e.state("name", int()), {
					1: { state: { name: (now: number) => String(now) } },
				}),
			/test.aged v2: "name" is on every reference: no edit changes it/,
		);
		assert.throws(
			// @ts-expect-error removing `name`
			() => evolveInterface(Aged, (e) => e.removeState("name")),
			/"name" is on every reference/,
		);
	});

	it("refuses an edit that does not return the editor it was given", () => {
		assert.throws(
			// Chord's rule, at runtime too.
			// @ts-expect-error an edit's result that is not the editor
			() => evolveInterface(DeviceV1, () => ({})),
			/must return the editor it was given/,
		);
	});
});

describe("an interface's rungs", () => {
	const Lamp = testNames.interface("lamp", {
		version: 1,
		ticks: {
			see: { label: label("see"), atLeast: "viewer" },
			switch: { label: label("switch"), for: "people", atLeast: "participant", gives: ["see"] },
			wire: { label: label("wire") },
		},
	});

	it("keeps each tick's reach, Admin's without `atLeast`", () => {
		assert.deepEqual(
			Object.fromEntries(Object.entries(Lamp.data.ticks).map(([tick, { atLeast }]) => [tick, atLeast])),
			{
				see: { people: { rung: "viewer", roles: [] }, agents: { rung: "viewer", roles: [] } },
				switch: { people: { rung: "participant", roles: [] }, agents: { rung: "participant", roles: [] } },
				wire: { people: { rung: "admin", roles: [] }, agents: { rung: "admin", roles: [] } },
			},
		);
	});

	it("leaves rungs out of its identity: a copy declaring other rungs is the same interface", () => {
		const Other = testNames.interface("lamp", {
			version: 1,
			ticks: {
				see: { label: label("see"), atLeast: "participant" },
				switch: { label: label("switch"), for: "people", atLeast: "editor", gives: ["see"] },
				wire: { label: label("wire"), atLeast: "editor" },
			},
		});
		assert.deepEqual(Other.identity, Lamp.identity);
	});

	it("carries its rungs to the next version, renamed; `atLeast` changes them; a lower giving tick is refused", () => {
		const next = evolveInterface(Lamp, (e) => e.renameTick("switch", "toggle"), {}, { atLeast: { wire: "editor" } });
		assert.deepEqual(next.data.ticks.toggle?.atLeast, {
			people: { rung: "participant", roles: [] },
			agents: { rung: "participant", roles: [] },
		});
		assert.deepEqual(next.data.ticks.wire?.atLeast, {
			people: { rung: "editor", roles: [] },
			agents: { rung: "editor", roles: [] },
		});
		assert.throws(
			() => evolveInterface(Lamp, (e) => e, {}, { atLeast: { switch: "viewer", see: "editor" } }),
			/test.lamp v2.ticks.switch: at viewer for people, gives "see", which is at editor/,
		);
	});
});
