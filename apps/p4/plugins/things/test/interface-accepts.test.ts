// The older versions a kind serves (`interface-accepts.ts`, target §7): for a kind implementing an interface, each
// older version's interface members map through the interface's own mappings composed from the current interface
// version down to the one that version implemented (state and results down, arguments up, events down, a step's own
// replacement `call` wrapped in the mappings below it), its own members through its own `accepts`, across kind-only
// versions too; the kind supplies exactly the rest (a removed method only kinds serve, a member removed and added again
// since), refused at load naming the member when it overrides what the interface maps or leaves a gap; a version is
// served without the kind's mappings only when nothing is left for it; a version with a refusal (the kind's own or the
// interface's) is served to nobody, so it is not bindable; and a consumer of an older version holds the kind through
// Chord and reads and calls through the composed mappings.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Contract,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	type KindName,
	method,
	obj,
	oneOf,
	type Reference,
	str,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { defineInterface, evolveInterface } from "../interface.ts";
import { kindAccepts, type OwnAccepts } from "../interface-accepts.ts";
import { defineThing, type ThingKind } from "../kind.ts";
import { NO_PARENT } from "../tables.ts";
import { type ThingAccepts, thingServer } from "../thing-server.ts";
import { type World, world } from "./world.ts";

const label = (key: string) => ({ namespace: "test", key, params: [] });
const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

const Args1 = obj({ command: str() });
const Args2 = obj({ command: str(), folder: str() });
const Args3 = obj({ command: str(), folder: str(), env: str() });
const Result1 = obj({ output: str() });
const Result2 = obj({ output: str(), code: int() });

/** Version 1: a status, a note, `exec`, `reset`, and an event. */
const V1 = defineInterface("test.device", {
	version: 1,
	state: { status: oneOf("ready", "unavailable"), note: str() },
	methods: { exec: method(Args1, Result1), reset: method() },
	events: { ping: obj({ at: int() }) },
	ticks: { use: { label: label("use"), for: "people" } },
});

/** Version 2: the status an object, `exec` takes a folder and answers a code, `note` and `reset` removed. */
const V2 = evolveInterface(
	V1,
	(e) =>
		e
			.state("status", obj({ kind: oneOf("ready", "unavailable") }))
			.method("exec", Args2, Result2)
			.removeState("note")
			.removeMethod("reset"),
	{
		1: {
			state: {
				status: (now: { kind: "ready" | "unavailable" }) => now.kind,
				note: (state: { status?: { kind: string } }) => `was ${state.status?.kind ?? "?"}`,
			},
			methods: {
				exec: {
					args: (old: { command: string }) => ({ ...old, folder: "/" }),
					result: (now: { output: string; code: number }) => ({ output: `${now.output} (${now.code})` }),
				},
			},
		},
	},
);

/** Version 3: `exec` takes an environment, `note` comes back as a number, the event's value changes. */
const V3 = evolveInterface(
	V2,
	(e) =>
		e
			.args("exec", Args3)
			.addState("note", int())
			.event("ping", obj({ at: int(), by: str() })),
	{
		2: {
			methods: {
				exec: {
					args: (old: { command: string; folder: string }) => ({
						...old,
						env: old.folder === "/" ? "root" : "dev",
					}),
				},
			},
			events: { ping: (now: { at: number; by: string }) => ({ at: now.at }) },
		},
	},
);

/** A kind at interface v1: its own address. */
const BoxV1 = defineThing("test.box", {
	implements: V1,
	version: 1,
	state: { address: str() },
	ticks: {},
});
/** Kind-only: a label. */
const BoxV2 = BoxV1.evolve((e) => e.addState("label", str()));
/** The interface's next version. */
const BoxV3 = BoxV2.evolve((e) => e, { implements: V2 });
/** Kind-only: the address an object; then the interface's third version. */
const BoxV4 = BoxV3.evolve((e) => e.state("address", obj({ host: str() })));
const BoxV5 = BoxV4.evolve((e) => e, { implements: V3 });

/** The address mapping of every version before 4. */
const address = (now: { host: string }) => now.host;

describe("a kind's older versions (interface members composed)", () => {
	it("maps each interface member down the interface's steps, its own members through its own mappings", () => {
		const { accepts } = kindAccepts(BoxV5.info, {
			1: { state: { address, note: () => "kept" }, methods: { reset: "refuse" } },
			2: { state: { address, note: () => "kept" }, methods: { reset: "refuse" } },
			3: { state: { address } },
			4: {},
		});
		assert.deepEqual(Object.keys(accepts), ["1", "2", "3", "4"]);
		const v1 = accepts[1]!;
		const status = v1.state!.status as (now: { kind: KindName }) => string;
		assert.equal(status({ kind: ids.kind("ready") }), "ready");
		const exec = v1.methods!.exec as { args: (old: unknown) => unknown; result: (now: unknown) => unknown };
		// Arguments up both steps, in their order (the second reads what the first added); the result down the one step
		// that changed it.
		assert.deepEqual(exec.args({ command: "ls" }), { command: "ls", folder: "/", env: "root" });
		assert.deepEqual(exec.result({ output: "x", code: 0 }), { output: "x (0)" });
		const ping = v1.events!.ping as (now: unknown) => unknown;
		assert.deepEqual(ping({ at: 1, by: "a" }), { at: 1 });
		// The kind's own, merged in.
		assert.equal(v1.state!.address, address);
		// Version 3 implements v2: only v3's step composes; `note` was added again since v2 removed it: nothing to map.
		const v3 = accepts[3]!;
		assert.deepEqual(Object.keys(v3.state!).sort(), ["address"]);
		const exec3 = v3.methods!.exec as { args: (old: unknown) => unknown; result?: unknown };
		assert.deepEqual(exec3.args({ command: "ls", folder: "/x" }), { command: "ls", folder: "/x", env: "dev" });
		assert.equal(exec3.result, undefined);
	});

	it("leaves to the kind what the steps can't compose, and refuses an override or a gap naming the member", () => {
		// `note` was removed by v2 and added again by v3; `reset` was removed without a mapping: only the kind maps them.
		assert.throws(
			() => kindAccepts(BoxV5.info, { 1: { state: { address }, methods: { reset: "refuse" } } }),
			/test.box accepts\[1\].state.note: missing mapping \(its interface leaves it to each kind\)/,
		);
		assert.throws(
			() =>
				kindAccepts(BoxV5.info, {
					1: { state: { address, note: () => "", status: () => "ready" }, methods: { reset: "refuse" } },
				}),
			/test.box accepts\[1\].state.status: its interface maps it; the kind maps only the rest/,
		);
		assert.throws(() => kindAccepts(BoxV5.info, { 9: {} }), /test.box accepts\[9\]: not an older version/);
	});

	it("serves a version without the kind's mappings only when nothing is left for it", () => {
		// Versions 1 to 3 need the address (kind-only) and versions 1 and 2 `note` and `reset`: none served.
		assert.deepEqual(Object.keys(kindAccepts(BoxV5.info).accepts), ["4"]);
		const v4 = kindAccepts(BoxV5.info).accepts[4]!;
		assert.deepEqual(Object.keys(v4.methods!), ["exec"]);
	});

	it("serves a removed method by the kind's own replacement, never as a value mapping", async () => {
		const call = async () => null;
		const { accepts } = kindAccepts(BoxV3.info, {
			1: { state: {}, methods: { reset: { call } } },
			2: { methods: { reset: { call } } },
		});
		assert.deepEqual(accepts[1]!.methods!.reset, { call });
		// The kind-only label (added at 2): nothing to map for version 1.
		assert.deepEqual(Object.keys(accepts), ["1", "2"]);
	});

	it("wraps an interface step's own replacement in the mappings below it", async () => {
		const W2 = evolveInterface(V1, (e) => e.args("exec", Args2), {
			1: { methods: { exec: { args: (old: { command: string }) => ({ ...old, folder: "/" }) } } },
		});
		const W3 = evolveInterface(W2, (e) => e.removeMethod("exec"), {
			2: {
				methods: {
					exec: {
						call: async (args: { command: string; folder: string }) => ({
							output: `${args.command} in ${args.folder}`,
						}),
					},
				},
			},
		});
		const Kind = defineThing("test.k", { implements: V1, version: 1, ticks: {} }).evolve((e) => e, {
			implements: W3,
		});
		const exec = kindAccepts(Kind.info).accepts[1]!.methods!.exec as {
			call: (args: unknown, ctx: unknown) => Promise<unknown>;
		};
		assert.deepEqual(await exec.call({ command: "ls" }, context), { output: "ls in /" });
	});

	it("serves a version with a refusal to nobody: it is not bindable, whether the kind's own or the interface's", () => {
		const served = kindAccepts(BoxV3.info, {
			1: { methods: { reset: "refuse" } },
			2: { methods: { reset: { call: async () => null } } },
		});
		assert.deepEqual(
			served.bindable.map(({ contract }) => contract.version),
			[2, 3],
		);
		const Refused = evolveInterface(V1, (e) => e.removeState("note"), { 1: { state: { note: "refuse" } } });
		const Kind = defineThing("test.k", { implements: V1, version: 1, ticks: {} }).evolve((e) => e, {
			implements: Refused,
		});
		assert.deepEqual(
			kindAccepts(Kind.info).bindable.map(({ contract }) => contract.version),
			[2],
		);
	});

	it("serves a kind implementing none with its own mappings as given", () => {
		const Plain = defineThing("test.plain", { version: 1, state: { title: str() }, ticks: {} });
		const Next = Plain.evolve((e) => e.state("title", int()));
		const title = (now: number) => String(now);
		assert.deepEqual(kindAccepts(Next.info, { 1: { state: { title } } }).accepts, { 1: { state: { title } } });
		assert.deepEqual(kindAccepts(Next.info).accepts, {});
	});
});

/** The kind at its fifth version, served: its members as plain constants, `exec` answering what it got. */
const boxFacet = defineFacet((host) =>
	thingServer(host, BoxV5, {
		implement: ({ self }) => ({
			ping: self.events<{ at: number; by: string }>(),
			status: constant({ kind: "ready" as const }),
			note: constant(3),
			address: constant({ host: "box" }),
			label: constant("L"),
			exec: async (args) => ({ output: `${args.command} ${args.folder} ${args.env}`, code: 0 }),
		}),
		accepts: {
			1: { state: { address, note: () => "kept" }, methods: { reset: "refuse" } },
			2: { state: { address, note: () => "kept" }, methods: { reset: { call: async () => null } } },
			3: { state: { address } },
		},
	}),
);

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context, [{ name: "test-box", facet: boxFacet }]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** Whether a plugin serving `kind` with `accepts` loads (Chord checks the table at the load): its error, if any. */
async function loadError(
	kind: ThingKind<Contract, unknown, unknown>,
	accepts?: OwnAccepts,
): Promise<string | undefined> {
	const facet = defineFacet((host) =>
		// Loading builds no object: `implement` never runs.
		thingServer(host, kind as ThingKind, { implement: () => ({}), ...(accepts === undefined ? {} : { accepts }) }),
	);
	try {
		await (await world(context, [{ name: "test-load", facet }])).close(context);
		return undefined;
	} catch (error) {
		return String((error as Error).cause ?? error);
	}
}

describe("who maps a name, decided per older version (Astra, Opus)", () => {
	it("a name the kind owned then and the interface owns now is the kind's for that version: unserved without its mapping, not a failed load", async () => {
		const Face1 = defineInterface("test.renamed", { version: 1, ticks: {} });
		const Face2 = evolveInterface(Face1, (e) => e.addState("info", int()));
		const K1 = defineThing("test.box", { implements: Face1, version: 1, state: { info: str() }, ticks: {} });
		const K3 = K1.evolve((e) => e.removeState("info").addState("details", str())).evolve((e) => e, {
			implements: Face2,
		});
		assert.deepEqual(
			kindAccepts(K3.info).bindable.map(({ contract }) => contract.version),
			[2, 3],
		);
		assert.equal(await loadError(K3), undefined);
		// With its own mapping of `info` for version 1, version 1 is served too.
		const own = { 1: { state: { info: String } } };
		assert.deepEqual(
			kindAccepts(K3.info, own).bindable.map(({ contract }) => contract.version),
			[1, 2, 3],
		);
		assert.equal(await loadError(K3, own), undefined);
	});

	it("a name the interface owned then and the kind owns now is the kind's: its own mapping is taken, not refused as an override", async () => {
		const Face1 = defineInterface("test.prev", { version: 1, state: { summary: str() }, ticks: {} });
		const Face2 = evolveInterface(Face1, (e) => e.removeState("summary"), { 1: { state: { summary: "refuse" } } });
		const K3 = defineThing("test.next", { implements: Face1, version: 1, ticks: {} })
			.evolve((e) => e, { implements: Face2 })
			.evolve((e) => e.addState("summary", int()));
		const own = { 1: { state: { summary: String } } };
		assert.deepEqual(kindAccepts(K3.info, own).accepts[1]!.state, own[1].state);
		assert.equal(await loadError(K3, own), undefined);
	});

	it("a kind adding its own member of a name the same step removes from the interface maps it itself (Opus probe 2)", () => {
		const Face1 = defineInterface("test.notes", {
			version: 1,
			state: { status: oneOf("ready", "unavailable"), note: str() },
			ticks: {},
		});
		const Face2 = evolveInterface(Face1, (e) => e.removeState("note"), {
			1: { state: { note: (state: { status?: string }) => `status was ${state.status}` } },
		});
		const K2 = defineThing("test.k", { implements: Face1, version: 1, ticks: {} }).evolve(
			(e) => e.addState("note", obj({ text: str() })),
			{ implements: Face2 },
		);
		// Chord sees `note` changed (a member at both versions): the kind's value mapping, not the interface's removal.
		assert.deepEqual(Object.keys(kindAccepts(K2.info).accepts), []);
		const note = kindAccepts(K2.info, { 1: { state: { note: (now: { text: string }) => now.text } } }).accepts[1]!
			.state!.note as (now: { text: string }) => string;
		assert.equal(note({ text: "hello" }), "hello");
	});
});

describe("a kind's own mappings checked by Chord (Astra)", () => {
	it("keeps a section the kind wrote, so an unknown one fails the load as a plain kind's does", async () => {
		const Aged = defineInterface("test.aged-sections", { version: 1, state: { age: int() }, ticks: {} });
		const Box = defineThing("test.sections", { implements: Aged, version: 1, state: { size: str() }, ticks: {} });
		const Next = Box.evolve((e) => e.state("size", int()));
		const typo = { 1: { states: { size: String } } } as unknown as OwnAccepts;
		assert.match((await loadError(Next, typo)) ?? "", /states/);
	});
});

describe("a removed state member's mapping from the whole state (Astra)", () => {
	it("gets `name`, which every state has, also through a later step", () => {
		const Face1 = defineInterface("test.aged", { version: 1, state: { age: int() }, ticks: {} });
		const Face2 = evolveInterface(Face1, (e) => e.removeState("age"), {
			1: { state: { age: (state: { name: string }) => state.name.length } },
		});
		// A later step: the state at the removal is mapped down from the current one, `name` carried.
		const Face3 = evolveInterface(Face2, (e) => e.addState("label", str()));
		const Box = defineThing("test.aged-box", { implements: Face1, version: 1, ticks: {} }).evolve((e) => e, {
			implements: Face3,
		});
		const age = kindAccepts(Box.info).accepts[1]!.state!.age as (state: { name: string }) => number;
		assert.equal(age({ name: "abc" }), 3);
	});

	it("hands a removal the interface's state, the same before and after a step that changes nothing (Astra)", () => {
		const Doc = defineInterface("test.metadata", { version: 1, state: { summary: str(), title: str() }, ticks: {} });
		const Meta = evolveInterface(Doc, (e) => e.removeState("summary"), {
			1: { state: { summary: (now: { name: string; title: string }) => Object.keys(now).sort().join(",") } },
		});
		// A kind with a member of its own: none of the interface's steps' business.
		const Editor = defineThing("test.editor", { implements: Doc, version: 1, state: { draft: str() }, ticks: {} });
		const atMeta = Editor.evolve((e) => e, { implements: Meta });
		const afterNoop = atMeta.evolve((e) => e, { implements: evolveInterface(Meta, (e) => e) });
		const state = { name: "N", title: "T", draft: "D" };
		const summary = (info: typeof atMeta.info) =>
			(kindAccepts(info).accepts[1]!.state!.summary as (current: typeof state) => string)(state);
		assert.deepEqual([summary(atMeta.info), summary(afterNoop.info)], ["name,title", "name,title"]);
	});

	it("composes successive removals: a member removed later is reconstructed through its own removal", () => {
		const Face1 = defineInterface("test.history", { version: 1, state: { a: str(), b: str(), c: str() }, ticks: {} });
		const Face2 = evolveInterface(Face1, (e) => e.removeState("a"), {
			1: { state: { a: (state: { b: string }) => `${state.b}a` } },
		});
		const Face3 = evolveInterface(Face2, (e) => e.removeState("b"), {
			2: { state: { b: (state: { c: string }) => `${state.c}b` } },
		});
		const Box = defineThing("test.history-box", { implements: Face1, version: 1, ticks: {} }).evolve((e) => e, {
			implements: Face3,
		});
		const table = kindAccepts(Box.info).accepts[1]!;
		assert.equal((table.state!.a as (state: { c: string }) => string)({ c: "c" }), "cba");
		assert.equal((table.state!.b as (state: { c: string }) => string)({ c: "c" }), "cb");
	});

	it("maps the state down once per step: one value read through six removals calls each removal's mapping once (Astra)", () => {
		let calls = 0;
		const back = () => {
			calls++;
			return "old";
		};
		const V1 = defineInterface("test.updates", {
			version: 1,
			state: { a: str(), b: str(), c: str(), d: str(), e: str(), f: str() },
			ticks: {},
		});
		const V2 = evolveInterface(V1, (e) => e.removeState("a"), { 1: { state: { a: back } } });
		const V3 = evolveInterface(V2, (e) => e.removeState("b"), { 2: { state: { b: back } } });
		const V4 = evolveInterface(V3, (e) => e.removeState("c"), { 3: { state: { c: back } } });
		const V5 = evolveInterface(V4, (e) => e.removeState("d"), { 4: { state: { d: back } } });
		const V6 = evolveInterface(V5, (e) => e.removeState("e"), { 5: { state: { e: back } } });
		const V7 = evolveInterface(V6, (e) => e.removeState("f"), { 6: { state: { f: back } } });
		const Box = defineThing("test.updated", { implements: V1, version: 1, ticks: {} }).evolve((e) => e, {
			implements: V7,
		});
		const a = kindAccepts(Box.info).accepts[1]!.state!.a as (state: { name: string }) => string;
		assert.equal(a({ name: "X" }), "old");
		assert.equal(calls, 6);
	});

	it("leaves a current member the caller isn't granted absent from the reconstructed state, through a later step", () => {
		const Face1 = defineInterface("test.granted", {
			version: 1,
			state: { a: str(), secret: str() },
			ticks: { see: { label: label("see"), gives: ["secret"] } },
		});
		const Face2 = evolveInterface(Face1, (e) => e.removeState("a"), {
			1: { state: { a: (state: { secret?: string }) => (Object.hasOwn(state, "secret") ? "seen" : "hidden") } },
		});
		const Face3 = evolveInterface(Face2, (e) => e.addState("label", str()));
		const Box = defineThing("test.granted-box", { implements: Face1, version: 1, ticks: {} }).evolve((e) => e, {
			implements: Face3,
		});
		const a = kindAccepts(Box.info).accepts[1]!.state!.a as (state: Record<string, string>) => string;
		assert.deepEqual([a({ name: "n" }), a({ name: "n", secret: "s" })], ["hidden", "seen"]);
	});
});

describe("an older consumer of a kind implementing an interface", () => {
	it("holds the kind at its version and reads and calls through the composed mappings", async () => {
		const thing = await store.make({ kind: BoxV5.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await w.host.root(async (ctx) => {
			// A consumer built against version 2 (interface v1, a kind-only label).
			const old = await ctx.get(BoxV2.contract, { workspace: pi, thing });
			assert.equal(old.status.value, "ready");
			assert.equal(old.address.value, "box");
			assert.equal(old.note.value, "kept");
			assert.deepEqual(await old.exec({ command: "ls" }, ctx), { output: "ls / root (0)" });
			assert.equal(await old.reset(ctx), null);
		}, context);
	});
});

describe("a kind's own mappings in the types", () => {
	it("requires its own members changed since, and leaves its interface's optional", () => {
		const typed = (): ThingAccepts<typeof BoxV5.contract, NonNullable<(typeof BoxV5)["~interface"]>>[] => [
			// Version 3 needs only its own address: the interface's `exec` comes composed.
			{ 3: { state: { address } } },
			// @ts-expect-error version 3 without its own address
			{ 3: { state: {} } },
			// @ts-expect-error a mapping of the wrong shape
			{ 3: { state: { address: (now: number) => now } } },
		];
		void typed;
	});

	it("takes the kind's own mapping alone where the interface serves a removed method itself (Astra)", () => {
		const Base = defineInterface("test.reader", {
			version: 1,
			methods: { close: method() },
			ticks: { read: { label: label("read") } },
		});
		const Closed = evolveInterface(Base, (e) => e.removeMethod("close"), {
			1: { methods: { close: { call: async () => null } } },
		});
		const Sized = defineThing("test.sized", { implements: Base, version: 1, state: { size: str() }, ticks: {} });
		const Next = Sized.evolve((e) => e.state("size", int()), { implements: Closed });
		const own: ThingAccepts<typeof Next.contract, typeof Closed> = { 1: { state: { size: String } } };
		assert.deepEqual(Object.keys(kindAccepts(Next.info, own).accepts[1]!.methods!), ["close"]);
	});
});
