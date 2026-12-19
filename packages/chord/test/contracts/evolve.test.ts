import { describe, expect, expectTypeOf, it } from "vitest";
import type { Context } from "../../src/context/index.ts";
import { type Contract, type CurrentTicks, contractData, type ShapeOf } from "../../src/contracts/contract.ts";
import type { CurrentStep } from "../../src/contracts/history.ts";
import {
	arr,
	bool,
	bytes,
	type EventMember,
	event,
	evolve,
	type GrantedName,
	hostKind,
	type Implementation,
	int,
	keyed,
	type ListOf,
	listOf,
	local,
	method,
	nul,
	obj,
	remote,
	type Static,
	str,
	type TickDeclaration,
	type TickName,
	tickMapping,
	whileFollowed,
} from "../../src/contracts/index.ts";
import type { Reference } from "../../src/host/index.ts";
import type { Watchable } from "../../src/watch.ts";
import { tickLabel, tickOf } from "../support.ts";

const Server = hostKind("server");

const Note = obj({ text: str() });

const NotesV1 = remote("notes", {
	version: 1,
	params: { session: str() },
	hostAddress: () => Server(),
	state: { notes: arr(Note), count: int() },
	methods: { add: method(Note, str()), clear: method() },
	ticks: { owner: { gives: ["count", "clear"] } },
});

const InfoV1 = local("info", { version: 1, params: {}, members: { title: str(), clear: method() } });

/** The current members of a contract, as Chord holds them. */
function current(contract: Contract) {
	const data = contractData(contract);
	const { members, grantable } = data.versions.at(-1)!;
	return { state: [...members.state.keys()], methods: [...members.methods.keys()], grantable, data };
}

/** The current ticks of a contract by name, each with what it gives. */
function currentTicks(contract: Contract): { readonly [tick: string]: readonly string[] } {
	return Object.fromEntries(
		contractData(contract)
			.versions.at(-1)!
			.ticks.map(({ name, gives }) => [name, gives]),
	);
}

/** The current version of a contract's type-level history. */
type VersionOf<C extends Contract> = CurrentStep<ShapeOf<C>["history"]>["version"];

/** The members of a remote implementation. */
type Members<C extends Contract> = Implementation<C>;

describe("edits", () => {
	it("state changes one state member, and keeps whether it is grantable", () => {
		const v2 = evolve(NotesV1, (e) => e.state("count", str()));
		expect(v2.version).toBe(2);
		expectTypeOf<ReturnType<Members<typeof v2>["count"]>["value"]>().toEqualTypeOf<string>();
		expectTypeOf<Members<typeof v2>["notes"]["value"]>().toEqualTypeOf<{ text: string }[]>();
		expect(current(v2).grantable.has("count")).toBe(true);
		// @ts-expect-error: `missing` is not a state member
		expect(() => evolve(NotesV1, (e) => e.state("missing", str()))).toThrow(
			"notes v2.state.missing: no such state member",
		);
	});

	it("addState adds a state member, a given one when a tick edit names it", () => {
		const v2 = evolve(NotesV1, (e) =>
			e
				.addState("total", int())
				.addState("hidden", int())
				.changeTick("owner", { gives: ["count", "clear", "hidden"] }),
		);
		expect(current(v2).state).toEqual(["notes", "count", "total", "hidden"]);
		expect([...current(v2).grantable].sort()).toEqual(["clear", "count", "hidden"]);
		expectTypeOf<Members<typeof v2>["total"]["value"]>().toEqualTypeOf<number>();
		expect(() => evolve(NotesV1, (e) => e.addState("notes", int()))).toThrow(
			"notes v2.state.notes: already declared",
		);
	});

	it("removeState removes a state member, also from what ticks give (D153 Q7)", () => {
		const v2 = evolve(NotesV1, (e) => e.removeState("count"));
		expect(current(v2).state).toEqual(["notes"]);
		expect(current(v2).grantable.has("count")).toBe(false);
		expect(currentTicks(v2)).toEqual({ owner: ["clear"] });
		expectTypeOf<GrantedName<typeof v2>>().toEqualTypeOf<"owner" | "clear">();
		expectTypeOf<keyof Members<typeof v2>>().toEqualTypeOf<"notes" | "add" | "clear">();
	});

	it("args and result change one side of a method", () => {
		const v2 = evolve(NotesV1, (e) => e.args("add", obj({ text: str(), tag: str() })).result("add", int()));
		expect(current(v2).data.versions[1]!.changes).toEqual([
			["add", "args"],
			["add", "result"],
		]);
		type Add = Members<typeof v2>["add"];
		expectTypeOf<Parameters<Add>[0]>().toEqualTypeOf<{ text: string; tag: string }>();
		expectTypeOf<Awaited<ReturnType<Add>>>().toEqualTypeOf<number>();
	});

	it("method replaces both sides", () => {
		const v2 = evolve(NotesV1, (e) => e.method("clear", obj({ all: bool() }), bool()));
		type Clear = Members<typeof v2>["clear"];
		expectTypeOf<Parameters<Clear>[0]>().toEqualTypeOf<{ all: boolean }>();
		expectTypeOf<Awaited<ReturnType<Clear>>>().toEqualTypeOf<boolean>();
		expect(current(v2).grantable.has("clear")).toBe(true);
		// @ts-expect-error: no method `missing`
		expect(() => evolve(NotesV1, (e) => e.method("missing", nul(), nul()))).toThrow('notes v2: no method "missing"');
	});

	it("addMethod adds a method, a given one when a tick edit names it", () => {
		const v2 = evolve(NotesV1, (e) =>
			e
				.addMethod("reset", nul(), nul())
				.addMethod("lock", str(), nul())
				.addTick("locker", { gives: ["lock"] }),
		);
		expect(current(v2).methods).toEqual(["add", "clear", "reset", "lock"]);
		expect(current(v2).grantable.has("lock")).toBe(true);
		expectTypeOf<Parameters<Members<typeof v2>["lock"]>[0]>().toEqualTypeOf<string>();
		expect(() => evolve(NotesV1, (e) => e.addMethod("add", nul(), nul()))).toThrow(
			"notes v2.methods.add: already declared",
		);
	});

	it("removeMethod removes a method", () => {
		const v2 = evolve(NotesV1, (e) => e.removeMethod("add"));
		expect(current(v2).methods).toEqual(["clear"]);
		expectTypeOf<keyof Members<typeof v2>>().toEqualTypeOf<"notes" | "count" | "clear">();
	});

	it("local edits are the same", () => {
		const v2 = evolve(InfoV1, (e) =>
			e
				.state("title", int())
				.addState("body", str())
				.addMethod("save", obj({ force: bool() }), nul())
				.removeMethod("clear"),
		);
		expect(current(v2)).toMatchObject({ state: ["title", "body"], methods: ["save"] });
		expectTypeOf<keyof Implementation<typeof v2>>().toEqualTypeOf<"title" | "body" | "save">();
		const v3 = evolve(v2, (e) => e.removeState("body").args("save", nul()));
		// Arguments changed to `null`: the method omits them now.
		expectTypeOf<Parameters<Implementation<typeof v3>["save"]>>().toEqualTypeOf<[context: Context]>();
	});

	it("checks every edit: closed arguments and the vocabulary", () => {
		// Each checked at the first read of the version (its fingerprint), not at the edit.
		expect(
			() => evolve(NotesV1, (e) => e.args("add", { type: "object", properties: { text: str() } })).fingerprint,
		).toThrow("notes v2.methods.add.args: argument objects must be closed");
		expect(
			() => evolve(InfoV1, (e) => e.addMethod("m", { type: "object", properties: {} }, nul())).fingerprint,
		).toThrow("info v2.members.m.args: argument objects must be closed");
		expect(() => evolve(NotesV1, (e) => e.state("count", { not: {} } as never)).fingerprint).toThrow(
			'notes v2.state.count: unsupported keyword "not"',
		);
		expect(() => evolve(NotesV1, (e) => e.state("count", { type: "object", properties: {} }))).not.toThrow();
	});
});

describe("keyed edits (slice 7b)", () => {
	const Store = local("store", { version: 1, params: {}, members: { notes: keyed(Note), n: int() } });

	it("changes, adds and removes a local contract's keyed members, each version fingerprinted", () => {
		const V2 = evolve(Store, (e) => e.keyed("notes", obj({ text: str(), tag: str() })).addKeyed("drafts", Note));
		const V3 = evolve(V2, (e) => e.removeKeyed("drafts"));
		const versions = contractData(V3).versions;
		expect(versions.map(({ members }) => [...members.keyed.keys()])).toEqual([
			["notes"],
			["notes", "drafts"],
			["notes"],
		]);
		expect(versions[1]!.changes).toEqual([
			["notes", "keyed"],
			["drafts", "keyed"],
		]);
		expect(new Set(versions.map(({ fingerprint }) => fingerprint)).size).toBe(3);
		// The same edits elsewhere give the same fingerprint (an old plugin's copy).
		const again = evolve(Store, (e) => e.keyed("notes", obj({ text: str(), tag: str() })).addKeyed("drafts", Note));
		expect(contractData(again).versions[1]!.fingerprint).toBe(versions[1]!.fingerprint);
	});

	it("refuses an unknown keyed member, one declared already, and a kind change", () => {
		expect(() => evolve(Store, (e) => e.keyed("missing" as "notes", Note))).toThrow("no such keyed member");
		expect(() => evolve(Store, (e) => e.addKeyed("n", Note))).toThrow("already declared");
		expect(() => evolve(Store, (e) => e.removeKeyed("missing" as "notes"))).toThrow("no such keyed member");
	});
});

describe("kinds and fixed parts", () => {
	it("a member's kind never changes, also not after a removal and re-add", () => {
		expect(() => evolve(NotesV1, (e) => e.removeState("count").addMethod("count", nul(), nul()))).toThrow(
			'notes v2.methods.count: "count" is a state member; its kind never changes',
		);
		const v2 = evolve(NotesV1, (e) => e.removeMethod("clear"));
		const v3 = evolve(v2, (e) => e.state("count", str()));
		expect(() => evolve(v3, (e) => e.addState("clear", str()))).toThrow(
			'notes v4.state.clear: "clear" is a method member; its kind never changes',
		);
	});

	it("whether a member is given never changes, also not after a removal and re-add (review round 1, Astra 4; D153 Q2)", () => {
		const never = "whether a member is given never changes across a history (a new base)";
		expect(() => evolve(NotesV1, (e) => e.changeTick("owner", { gives: ["count", "clear", "notes"] }))).toThrow(
			`notes v2: "notes" a tick gives it now: ${never}`,
		);
		expect(() => evolve(NotesV1, (e) => e.changeTick("owner", { gives: ["count"] }))).toThrow(
			`notes v2: "clear" no tick gives it any more: ${never}`,
		);
		expect(() => evolve(NotesV1, (e) => e.removeTick("owner"))).toThrow(`"count" no tick gives it any more`);
		const v2 = evolve(NotesV1, (e) => e.removeMethod("clear").removeState("count"));
		expect(() => evolve(v2, (e) => e.addMethod("clear", nul(), nul()))).toThrow(
			`notes v3: "clear" no tick gives it any more`,
		);
		expect(() =>
			evolve(v2, (e) => e.addState("count", int()).changeTick("owner", { gives: ["count"] })),
		).not.toThrow();
		// Moving a member from one tick to another keeps it given.
		const v3 = evolve(NotesV1, (e) =>
			e.changeTick("owner", { gives: ["count"] }).addTick("wiper", { gives: ["clear"] }),
		);
		expect([...current(v3).grantable].sort()).toEqual(["clear", "count"]);
	});

	// Found by the review of round 1 (Astra 5): a member only a draft had counted as a plain member of the history.
	it("whether a member is given counts the versions that had it: one only an unpublished draft had is new", () => {
		const interim = evolve(NotesV1, (e) =>
			e
				.addState("photo", str())
				.changeTick("owner", { gives: ["count", "clear", "photo"] })
				.removeState("photo"),
		);
		expect(contractData(interim).versions.some(({ members }) => members.state.has("photo"))).toBe(false);
		const given = evolve(interim, (e) =>
			e.addState("photo", str()).changeTick("owner", { gives: ["count", "clear", "photo"] }),
		);
		expect(current(given).grantable.has("photo")).toBe(true);
		expect(current(evolve(interim, (e) => e.addState("photo", str()))).grantable.has("photo")).toBe(false);
		// Once published, its answer is the history's: given, removed and re-added plain is a new base.
		const gone = evolve(given, (e) => e.removeState("photo"));
		expect(() => evolve(gone, (e) => e.addState("photo", str()))).toThrow(
			`notes v5: "photo" no tick gives it any more`,
		);
	});

	it("a name is a member or a tick across the whole history (D153 Q5)", () => {
		const Doc = remote("doc", { version: 1, params: {}, hostAddress: () => Server(), ticks: { export: {} } });
		const V2 = evolve(Doc, (e) => e.addState("n", int()));
		expectTypeOf<TickName<typeof V2>>().toEqualTypeOf<"export">();
		expect(() => evolve(Doc, (e) => e.addState("export", int()))).toThrow("doc v2.state.export: already declared");
		const V3 = evolve(Doc, (e) => e.removeTick("export"));
		expect(() => evolve(V3, (e) => e.addState("export", int()))).toThrow(
			'doc v3.state.export: "export" is a tick; a name is a member or a tick, never both',
		);
		const V4 = evolve(V2, (e) => e.removeState("n"));
		expect(() => evolve(V4, (e) => e.addTick("n", {}))).toThrow(
			'doc v4.ticks.n: "n" is a state member; a name is a member or a tick, never both',
		);
		// A removed tick's name may come back as a tick: a new tick, which no older one maps to.
		const V5 = evolve(V3, (e) => e.addTick("export", {}));
		expect(tickMapping(V5, 1)?.get("export")).toEqual([]);
		expect(tickMapping(V5, 2)).toEqual(new Map());
	});

	it("a new base is a full declaration with an explicit version and no older versions", () => {
		const base = remote("notes", {
			version: 5,
			params: { session: str(), tenant: str() },
			hostAddress: () => Server(),
		});
		expect(contractData(base).versions.map(({ version }) => version)).toEqual([5]);
		expect(evolve(base, (e) => e).version).toBe(6);
	});

	it("evolve must return the editor it was given", () => {
		const other = evolve(NotesV1, (e) => e);
		expect(other.version).toBe(2);
		let foreign: unknown;
		evolve(InfoV1, (e) => {
			foreign = e;
			return e;
		});
		expect(() => evolve(NotesV1, () => foreign as never)).toThrow(
			"notes v2: evolve must return the editor it was given",
		);
	});

	it("leaves the previous contract untouched", () => {
		evolve(NotesV1, (e) => e.removeState("count").removeMethod("add"));
		expect(current(NotesV1)).toMatchObject({ state: ["notes", "count"], methods: ["add", "clear"] });
	});
});

describe("long histories", () => {
	it("count versions beyond 9 and 99, at runtime and in the types", () => {
		let contract: Contract = InfoV1;
		for (let step = 0; step < 120; step++) contract = evolve(contract, (e) => e);
		expect(contract.version).toBe(121);
		expect(contractData(contract).versions).toHaveLength(121);

		const v9 = local("i", { version: 9, params: {}, members: { s: str() } });
		const v10 = evolve(v9, (e) => e);
		const v99 = local("i", { version: 99, params: {}, members: { s: str() } });
		const v100 = evolve(v99, (e) => e);
		const v101 = evolve(v100, (e) => e.state("s", int()));
		expectTypeOf<VersionOf<typeof v10>>().toEqualTypeOf<"10">();
		expectTypeOf<VersionOf<typeof v100>>().toEqualTypeOf<"100">();
		expectTypeOf<VersionOf<typeof v101>>().toEqualTypeOf<"101">();
	});

	it("the types track every step with its changes", () => {
		const v2 = evolve(NotesV1, (e) => e.state("count", str()).addMethod("reset", nul(), nul()));
		type History = ShapeOf<typeof v2>["history"];
		expectTypeOf<History["length"]>().toEqualTypeOf<2>();
		expectTypeOf<History[1]["changes"]>().toEqualTypeOf<["count", "state"] | ["reset", "args" | "result"]>();
		expectTypeOf<Static<History[0]["members"]["state"]["count"]>>().toEqualTypeOf<number>();
	});
});

describe('event edits (decision "Events: fire-and-forget members")', () => {
	const Sample = obj({ y: int() });
	const Match = remote("match", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { score: int() },
		events: { paddle: Sample },
		ticks: { player: { gives: ["paddle"] } },
	});

	it("change, add and remove an event member, each a change of its own kind, typed", () => {
		const V2 = evolve(Match, (e) => e.event("paddle", obj({ y: int(), t: int() })).addEvent("ball", Sample));
		const V3 = evolve(V2, (e) => e.removeEvent("paddle"));
		const versions = contractData(V3).versions;
		expect(versions.map(({ members }) => [...members.events.keys()])).toEqual([
			["paddle"],
			["paddle", "ball"],
			["ball"],
		]);
		expect(versions[1]!.changes).toEqual([
			["paddle", "event"],
			["ball", "event"],
		]);
		expect(new Set(versions.map(({ fingerprint }) => fingerprint)).size).toBe(3);
		expectTypeOf<Members<typeof V2>["paddle"]>().toEqualTypeOf<() => EventMember<{ y: number; t: number }>>();
		expectTypeOf<Members<typeof V2>["ball"]>().toEqualTypeOf<EventMember<{ y: number }>>();
	});

	it("are the same in a local contract", () => {
		const Store = local("store", { version: 1, params: {}, members: { paddle: event(Sample) } });
		const V2 = evolve(Store, (e) => e.event("paddle", obj({ y: int(), t: int() })).addEvent("ball", Sample));
		const V3 = evolve(V2, (e) => e.removeEvent("ball"));
		expect(contractData(V3).versions.map(({ members }) => [...members.events.keys()])).toEqual([
			["paddle"],
			["paddle", "ball"],
			["paddle"],
		]);
	});

	it("refuse an unknown event member, one declared already, and bytes", () => {
		expect(() => evolve(Match, (e) => e.event("missing" as "paddle", Sample))).toThrow("no such event member");
		expect(() => evolve(Match, (e) => e.addEvent("score", Sample))).toThrow("already declared");
		expect(() => evolve(Match, (e) => e.removeEvent("missing" as "paddle"))).toThrow("no such event member");
		expect(() => evolve(Match, (e) => e.addEvent("frame", obj({ data: bytes() })))).toThrow(
			"an event's values are JSON only",
		);
	});
});

describe("adding a group of members", () => {
	/** A member group as a plugin spreads it into a new kind: its members by side, and more it carries. */
	const Text = {
		name: "test.text",
		state: { text: str() },
		methods: { textEdit: method(obj({ seq: int() }), int()), textOpen: method(undefined, str()) },
		events: { textCursors: obj({ client: int() }) },
		reads: ["text", "textOpen", "textCursors"],
		writes: ["textEdit"],
	} as const;
	const Doc = remote("doc", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { title: str() },
		methods: { rename: method(str()) },
		ticks: { read: { gives: ["title"] }, write: { gives: ["read", "rename"] } },
	});

	it("adds each member as its single add would, typed, and a tick edit gives them", () => {
		const V2 = evolve(Doc, (e) =>
			e
				.addMembers(Text)
				.changeTick("read", { gives: ["title", ...Text.reads] })
				.changeTick("write", { gives: ["read", "rename", ...Text.writes] }),
		);
		const One = evolve(Doc, (e) =>
			e
				.addState("text", Text.state.text)
				.addMethod("textEdit", Text.methods.textEdit.args, Text.methods.textEdit.result)
				.addMethod("textOpen", Text.methods.textOpen.args, Text.methods.textOpen.result)
				.addEvent("textCursors", Text.events.textCursors)
				.changeTick("read", { gives: ["title", ...Text.reads] })
				.changeTick("write", { gives: ["read", "rename", ...Text.writes] }),
		);
		const [, added] = contractData(V2).versions;
		const [, single] = contractData(One).versions;
		expect(added!.fingerprint).toBe(single!.fingerprint);
		expect(added!.changes).toEqual(single!.changes);
		expectTypeOf<Members<typeof V2>>().toEqualTypeOf<Members<typeof One>>();
		expectTypeOf<Members<typeof V2>["textCursors"]>().toEqualTypeOf<() => EventMember<{ client: number }>>();
	});

	it("are the same in a local contract", () => {
		const Store = local("store", { version: 1, params: {}, members: { title: str() } });
		const V2 = evolve(Store, (e) => e.addMembers(Text));
		const [, version] = contractData(V2).versions;
		expect([
			...version!.members.state.keys(),
			...version!.members.methods.keys(),
			...version!.members.events.keys(),
		]).toEqual(["title", "text", "textEdit", "textOpen", "textCursors"]);
	});

	it("refuses a member declared already, as its single add does", () => {
		expect(() => evolve(Doc, (e) => e.addMembers({ state: { title: str() } }))).toThrow("already declared");
		expect(() => evolve(Doc, (e) => e.addMembers({ events: { frame: obj({ data: bytes() }) } }))).toThrow(
			"an event's values are JSON only",
		);
	});
});

describe("followed edits (ERNDL-1242: an edit, not a new history base)", () => {
	it("make a member followed or plain again with state; add and remove followed members", () => {
		const V2 = evolve(NotesV1, (e) =>
			e
				.state("notes", listOf(Note))
				.addState("shown", whileFollowed(str()))
				.changeTick("owner", { gives: ["count", "clear", "shown"] }),
		);
		const V3 = evolve(V2, (e) => e.state("notes", arr(Note)).removeState("shown"));
		const followedAt = (contract: Contract) => [...contractData(contract).versions.at(-1)!.followed].sort();
		expect([followedAt(NotesV1), followedAt(V2), followedAt(V3)]).toEqual([[], ["notes", "shown"], []]);
		expect([...contractData(V2).versions.at(-1)!.grantable].sort()).toEqual(["clear", "count", "shown"]);
		expectTypeOf<Implementation<typeof V2>["notes"]>().toEqualTypeOf<Watchable<ListOf<{ text: string }>>>();
		expect(contractData(V2).versions.at(-1)!.changes).toEqual([
			["notes", "state"],
			["shown", "state"],
		]);
		// Version 1's members stay as they were: an older consumer's binding has `notes` plain.
		expect([...contractData(V2).versions[0]!.followed]).toEqual([]);
	});
});

describe("tick edits (D149, D153 Q3, Q4, Q7)", () => {
	const Canvas = remote("canvas", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { shapes: arr(str()), history: arr(str()) },
		methods: { add: method(str()), clear: method(), undo: method() },
		ticks: {
			draw: { label: tickLabel("draw"), gives: ["add", "undo"] },
			export: {},
			moderate: { gives: ["clear", "history", "export"] },
		},
	});

	it("addTick adds a tick, typed; its gives are checked at the end of the version", () => {
		const V2 = evolve(Canvas, (e) =>
			e.addMethod("lock", nul(), nul()).addTick("lock_all", { gives: ["lock", "draw"] }),
		);
		expect(currentTicks(V2)).toMatchObject({ lock_all: ["draw", "lock"] });
		expect(tickOf(V2, "lock_all").members).toEqual(["add", "lock", "undo"]);
		expectTypeOf<TickName<typeof V2>>().toEqualTypeOf<"draw" | "export" | "moderate" | "lock_all">();
		expect(() => evolve(Canvas, (e) => e.addTick("draw", {}))).toThrow("canvas v2.ticks.draw: already declared");
		expect(() => evolve(Canvas, (e) => e.addTick("add", {}))).toThrow("canvas v2.ticks.add: already declared");
		expect(() => evolve(Canvas, (e) => e.addTick("x", { gives: ["nope" as "add"] }))).toThrow(
			'canvas v2.ticks.x.gives: "nope" is no member or tick',
		);
		expect(() =>
			evolve(InfoV1, (e) => (e as never as { addTick(...args: unknown[]): never }).addTick("t", {})),
		).toThrow("info v2: only a remote contract has ticks");
	});

	it("changeTick changes a label alone (the fingerprint stays) or what a tick gives", () => {
		const relabelled = evolve(Canvas, (e) => e.changeTick("draw", { label: tickLabel("paint") }));
		expect(relabelled.fingerprint).toBe(Canvas.fingerprint);
		expect(tickOf(relabelled, "draw").label).toEqual(tickLabel("paint"));
		const changed = evolve(Canvas, (e) =>
			e.changeTick("export", { gives: ["undo"] }).changeTick("draw", { gives: ["add"] }),
		);
		expect(changed.fingerprint).not.toBe(Canvas.fingerprint);
		expect(currentTicks(changed)).toMatchObject({ draw: ["add"], export: ["undo"] });
		expect(() =>
			evolve(Canvas, (e) =>
				e
					.changeTick("draw", { gives: ["moderate"] })
					.changeTick("moderate", { gives: ["draw", "clear", "history", "undo"] }),
			),
		).toThrow("a cycle of ticks");
	});

	it("renameTick keeps label and gives, and ticks that gave it give the new name", () => {
		const V2 = evolve(Canvas, (e) => e.renameTick("export", "download"));
		expect(currentTicks(V2)).toEqual({
			download: [],
			draw: ["add", "undo"],
			moderate: ["clear", "download", "history"],
		});
		expectTypeOf<TickName<typeof V2>>().toEqualTypeOf<"draw" | "moderate" | "download">();
		expect(tickMapping(V2, 1)).toEqual(
			new Map([
				["draw", ["draw"]],
				["export", ["download"]],
				["moderate", ["moderate"]],
			]),
		);
		expect(() => evolve(Canvas, (e) => e.renameTick("export", "draw"))).toThrow(
			"canvas v2.ticks.draw: already declared",
		);
	});

	it("removeTick drops it from every gives; a removed member leaves every gives", () => {
		const V2 = evolve(Canvas, (e) => e.removeTick("export").removeMethod("undo"));
		expect(currentTicks(V2)).toEqual({ draw: ["add"], moderate: ["clear", "history"] });
		expectTypeOf<GrantedName<typeof V2>>().toEqualTypeOf<"draw" | "moderate" | "add" | "clear" | "history">();
		expect(tickMapping(V2, 1)?.get("export")).toEqual([]);
	});

	it("splitTick replaces a tick by new ones declared in the edit; ticks that gave it give all of them", () => {
		const V2 = evolve(Canvas, (e) =>
			e.splitTick("draw", { compose: { label: tickLabel("compose"), gives: ["add"] }, revert: { gives: ["undo"] } }),
		);
		expect(currentTicks(V2)).toEqual({
			compose: ["add"],
			export: [],
			moderate: ["clear", "export", "history"],
			revert: ["undo"],
		});
		expect(tickMapping(V2, 1)?.get("draw")).toEqual(["compose", "revert"]);
		expectTypeOf<TickName<typeof V2>>().toEqualTypeOf<"export" | "moderate" | "compose" | "revert">();
		const gaveIt = evolve(Canvas, (e) => e.changeTick("moderate", { gives: ["clear", "history", "export", "draw"] }));
		const V3 = evolve(gaveIt, (e) =>
			e.splitTick("draw", { compose: { gives: ["add"] }, revert: { gives: ["undo"] } }),
		);
		expect(currentTicks(V3).moderate).toEqual(["clear", "compose", "export", "history", "revert"]);
		expect(() => evolve(Canvas, (e) => e.splitTick("draw", { compose: { gives: ["add", "undo"] } }))).toThrow(
			"canvas v2.ticks.draw: a split names at least two new ticks (one is renameTick)",
		);
		const tickNamed = () =>
			// @ts-expect-error a target is named unlike every tick
			evolve(Canvas, (e) => e.splitTick("draw", { export: {}, other: { gives: ["add", "undo"] } }));
		expect(tickNamed).toThrow("canvas v2.ticks.export: already declared");
		const intoItself = () =>
			// @ts-expect-error a split's targets are new names, `from` included
			evolve(Canvas, (e) => e.splitTick("draw", { draw: {}, other: { gives: ["add", "undo"] } }));
		expect(intoItself).toThrow("canvas v2.ticks.draw: already declared");
	});

	it("compose in order within a version, and over versions in tickMapping", () => {
		const V2 = evolve(Canvas, (e) =>
			e.renameTick("draw", "paint").splitTick("paint", { compose: { gives: ["add"] }, revert: { gives: ["undo"] } }),
		);
		const V3 = evolve(V2, (e) => e.renameTick("revert", "rewind").removeTick("export").addTick("export_all", {}));
		expect(tickMapping(V3, 1)).toEqual(
			new Map([
				["draw", ["compose", "rewind"]],
				["export", []],
				["moderate", ["moderate"]],
			]),
		);
		expect(tickMapping(V3, 2)).toEqual(
			new Map([
				["compose", ["compose"]],
				["export", []],
				["moderate", ["moderate"]],
				["revert", ["rewind"]],
			]),
		);
		expect(tickMapping(V3, 3)?.get("export_all")).toEqual(["export_all"]);
		// The older contracts keep their own images: a history's images are its own.
		expect(tickMapping(V2, 1)?.get("draw")).toEqual(["compose", "revert"]);
		expect([tickMapping(V3, 4), tickMapping(V3, 0)]).toEqual([undefined, undefined]);
	});

	// Found by the review of round 1 (Astra 1, 2): a variable's gives took the label-only overload; a split target
	// could not give a sibling in the types though it may at runtime.
	it("type what a changeTick of a variable with gives gives, and split targets giving their siblings", () => {
		const update = { label: tickLabel("show"), gives: ["photo"] } as const;
		const V2 = evolve(Canvas, (e) => e.addState("photo", str()).changeTick("export", update));
		expect(currentTicks(V2).export).toEqual(["photo"]);
		expectTypeOf<Members<typeof V2>["photo"]>().toEqualTypeOf<() => Watchable<string>>();
		const read = (ref: Reference<typeof V2>) => {
			// @ts-expect-error a member a tick gives may be absent: its reader checks it
			return ref.photo.value;
		};
		expect(read).toBeTypeOf("function");
		const Split = evolve(Canvas, (e) =>
			e.splitTick("draw", { compose: { gives: ["add"] }, revise: { gives: ["undo", "compose"] } }),
		);
		expect(currentTicks(Split).revise).toEqual(["compose", "undo"]);
		expectTypeOf<TickName<typeof Split>>().toEqualTypeOf<"export" | "moderate" | "compose" | "revise">();
		const unknown = () =>
			// @ts-expect-error a target gives members, the other ticks and its siblings only
			evolve(Canvas, (e) => e.splitTick("draw", { compose: { gives: ["add"] }, revise: { gives: ["nope"] } }));
		expect(unknown).toThrow('canvas v2.ticks.revise.gives: "nope" is no member or tick');
		const memberNamed = () =>
			// @ts-expect-error a target is named unlike every member and tick
			evolve(Canvas, (e) => e.splitTick("draw", { add: {}, other: { gives: ["undo"] } }));
		expect(memberNamed).toThrow("canvas v2.ticks.add: already declared");
	});

	// D183 (review of round 2, Astra): an edit's gives the types cannot read is refused, as in a declaration.
	it("take a tick edit's gives as the types read it exactly: absent, undefined, inline, as const, satisfies", () => {
		const listed = ["add"] as const;
		const satisfied = { gives: ["add"] } as const satisfies TickDeclaration<"add">;
		const V2 = evolve(Canvas, (e) =>
			e
				.addTick("a1", {})
				.addTick("a2", { gives: undefined })
				.addTick("a3", { gives: ["add"] })
				.addTick("a4", { gives: listed })
				.addTick("a5", satisfied)
				.changeTick("export", { gives: listed })
				.splitTick("moderate", {
					wipe: { gives: ["clear"] },
					look: satisfied,
					keep: { gives: ["history", "wipe"] },
				}),
		);
		expect(currentTicks(V2)).toMatchObject({
			a1: [],
			a2: [],
			a3: ["add"],
			a4: ["add"],
			a5: ["add"],
			export: ["add"],
		});
		type Ticks = CurrentTicks<typeof V2>;
		expectTypeOf<[Ticks["a2"]["gives"][number]]>().toEqualTypeOf<[never]>();
		expectTypeOf<Ticks["a4"]["gives"][number]>().toEqualTypeOf<"add">();
		expectTypeOf<Ticks["look"]["gives"][number]>().toEqualTypeOf<"add">();
		const widened: "add"[] = ["add"];
		const annotated: TickDeclaration<"add"> = { gives: ["add"] };
		const added = () =>
			// @ts-expect-error a widened list may hold any of its names
			evolve(Canvas, (e) => e.addTick("w", { gives: widened }));
		const addedAnnotated = () =>
			// @ts-expect-error gives optional in its type: it may give `add` or not
			evolve(Canvas, (e) => e.addTick("w", annotated));
		const changed = () =>
			// @ts-expect-error the same for a change of what a tick gives
			evolve(Canvas, (e) => e.changeTick("export", { gives: widened }));
		const split = () =>
			// @ts-expect-error and for a split's target
			evolve(Canvas, (e) => e.splitTick("draw", { compose: annotated, revert: { gives: ["undo"] } }));
		// A union through a `const` generic (review of round 3, Astra): refused in each edit.
		const exact = <const D extends TickDeclaration<"add" | "undo">>(declared: D) => declared;
		const choose = (add: boolean) => (add ? "add" : "undo");
		const slot = exact({ gives: [choose(true)] });
		const addedUnion = () =>
			// @ts-expect-error a slot that may be either name
			evolve(Canvas, (e) => e.addTick("w", slot));
		const changedUnion = () =>
			// @ts-expect-error the same for a change
			evolve(Canvas, (e) => e.changeTick("export", slot));
		const splitUnion = () =>
			// @ts-expect-error and for a split's target
			evolve(Canvas, (e) => e.splitTick("draw", { compose: slot, revert: { gives: ["undo"] } }));
		// A union of whole target tables (review of round 4, Astra), refused as a declaration's.
		const targets = (flag: boolean) =>
			flag
				? ({ compose: { gives: ["add"] }, revert: { gives: ["undo"] } } as const)
				: ({ compose: { gives: ["undo"] }, revert: { gives: ["add"] } } as const);
		const splitTables = () =>
			evolve(Canvas, (e) =>
				// @ts-expect-error each table gives other members
				e.splitTick<"draw", ReturnType<typeof targets>>("draw", targets(true)),
			);
		// At runtime each declares as written: the types refuse only what they cannot tell.
		for (const edit of [added, addedAnnotated, changed, split, addedUnion, changedUnion, splitUnion, splitTables]) {
			expect(edit).not.toThrow();
		}
	});

	// Found by the review of round 1 (Astra 6): `??` kept a supplied null; a rename could publish a name given twice.
	it("keep a JavaScript caller's edits to the declaration's rules: null refused, a name given once", () => {
		const nulled = (field: string) => () => evolve(Canvas, (e) => e.changeTick("draw", { [field]: null } as never));
		expect(nulled("label")).toThrow("canvas v2.ticks.draw.label: expected a message");
		expect(nulled("gives")).toThrow("canvas v2.ticks.draw.gives: expected a list of member and tick names");
		const V2 = evolve(Canvas, (e) =>
			e.addTick("manager", { gives: ["draw", "author" as "draw"] }).renameTick("draw", "author"),
		);
		expect(currentTicks(V2).manager).toEqual(["author"]);
		expect(() => evolve(Canvas, (e) => e.addTick("twice", { gives: ["add", "add"] }))).toThrow(
			'canvas v2.ticks.twice.gives: "add" is named twice',
		);
	});

	it("are refused where a name does not fit: no such tick, a member's name", () => {
		expect(() => evolve(Canvas, (e) => e.removeTick("nope" as "draw"))).toThrow("canvas v2.ticks.nope: no such tick");
		expect(() => evolve(Canvas, (e) => e.renameTick("draw", "add"))).toThrow("canvas v2.ticks.add: already declared");
		expect(() => evolve(Canvas, (e) => e.changeTick("draw", { gives: ["add", "undo"], for: "x" } as never))).toThrow(
			'canvas v2.ticks.draw: unknown key "for"',
		);
	});
});
