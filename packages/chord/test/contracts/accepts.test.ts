import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { withCancel } from "../../src/context/index.ts";
import {
	type AcceptsTable,
	arr,
	event,
	evolve,
	hostKind,
	int,
	keyed,
	local,
	method,
	nul,
	obj,
	remote,
	str,
} from "../../src/contracts/index.ts";
import { checkAccepts } from "../../src/contracts/internal.ts";
import type { Watchable } from "../../src/watch.ts";

const Server = hostKind("server");

const Note = obj({ text: str() });
const NoteV2 = obj({ text: str(), tag: str() });

const NotesV1 = remote("notes", {
	version: 1,
	params: { session: str() },
	hostAddress: () => Server(),
	state: { notes: arr(Note), count: int() },
	methods: { add: method(Note, str()), clear: method() },
	ticks: { owner: { gives: ["count", "clear"] } },
});

/** Calls `checkAccepts` through an untyped door, as a JavaScript caller would. */
const checkUntyped = checkAccepts as (contract: unknown, accepts: unknown) => unknown;

const toV1 = (note: { text: string; tag: string }) => ({ text: note.text });

describe("state mappings", () => {
	const v2 = evolve(NotesV1, (e) => e.state("notes", arr(NoteV2)));

	it("a changed member maps the current member to the old one", () => {
		const accepts: AcceptsTable<typeof v2> = { 1: { state: { notes: (current) => current.map(toV1) } } };
		expect(checkAccepts(v2, accepts)).toEqual({ versions: [{ version: 1, fingerprint: NotesV1.fingerprint }] });
		// @ts-expect-error: the changed member needs a mapping
		expect(() => checkAccepts(v2, { 1: { state: {} } })).toThrow("notes accepts[1].state.notes: missing mapping");
		// @ts-expect-error: "refuse" is only for removed members
		expect(() => checkAccepts(v2, { 1: { state: { notes: "refuse" } } })).toThrow(
			"notes accepts[1].state.notes: expected a function",
		);
		// @ts-expect-error: the mapping returns the old shape, not the current one
		checkAccepts(v2, { 1: { state: { notes: (current) => current.map((note) => note.tag) } } });
	});

	it("a removed member maps the whole current state, or refuses; a given one like any", () => {
		const v3 = evolve(v2, (e) => e.removeState("count"));
		const accepts: AcceptsTable<typeof v3> = {
			1: { state: { notes: (current) => current.map(toV1), count: (state) => state.notes.length } },
			2: { state: { count: "refuse" } },
		};
		expect(checkAccepts(v3, accepts).versions.map(({ version }) => version)).toEqual([1, 2]);
		expect(() => checkUntyped(v3, { 2: { state: { count: 1 } } })).toThrow(
			'notes accepts[2].state.count: expected a function or "refuse"',
		);
	});

	it("an absent section is allowed only when nothing is needed there", () => {
		// @ts-expect-error: the state section is needed
		expect(() => checkAccepts(v2, { 1: {} })).toThrow("notes accepts[1].state.notes: missing mapping");
		const v3 = evolve(v2, (e) => e.addState("total", int()));
		expect(() => checkAccepts(v3, { 2: {} })).not.toThrow();
		expect(() => checkAccepts(v3, { 2: { state: {}, methods: {} } })).not.toThrow();
	});

	it("unnecessary mappings are refused", () => {
		expect(() =>
			// @ts-expect-error: count did not change
			checkAccepts(v2, { 1: { state: { notes: (c) => c.map(toV1), count: (c) => c } } }),
		).toThrow("notes accepts[1].state.count: unnecessary mapping");
		const v3 = evolve(v2, (e) => e.addState("total", int()));
		// @ts-expect-error: added members need nothing
		expect(() => checkAccepts(v3, { 2: { state: { total: () => 0 } } })).toThrow(
			"notes accepts[2].state.total: unnecessary mapping",
		);
	});

	it("is checked by edit, not by schema: a no-op edit and a reverted change still need mappings", () => {
		const noop = evolve(NotesV1, (e) => e.state("notes", arr(Note)));
		// @ts-expect-error: the edit needs an (identity) mapping
		expect(() => checkAccepts(noop, { 1: {} })).toThrow("notes accepts[1].state.notes: missing mapping");
		expect(() => checkAccepts(noop, { 1: { state: { notes: (current) => current } } })).not.toThrow();
		const reverted = evolve(v2, (e) => e.state("notes", arr(Note)));
		expect(() => checkAccepts(reverted, { 1: { state: { notes: (current) => current } } })).not.toThrow();
		const readded = evolve(NotesV1, (e) =>
			e
				.removeState("count")
				.addState("count", int())
				.changeTick("owner", { gives: ["count", "clear"] }),
		);
		expect(() => checkAccepts(readded, { 1: { state: { count: (current) => current } } })).not.toThrow();
	});
});

describe("method mappings", () => {
	it("changed args map old to current; a changed result maps current to old; both need both", () => {
		const args = evolve(NotesV1, (e) => e.args("add", NoteV2));
		expect(() =>
			checkAccepts(args, { 1: { methods: { add: { args: (old) => ({ ...old, tag: "" }) } } } }),
		).not.toThrow();
		expect(() =>
			// @ts-expect-error: only args changed
			checkAccepts(args, { 1: { methods: { add: { args: (old) => ({ ...old, tag: "" }), result: (r) => r } } } }),
		).toThrow("notes accepts[1].methods.add.result: unnecessary mapping");
		// @ts-expect-error: args must produce the current shape
		checkAccepts(args, { 1: { methods: { add: { args: (old) => old } } } });

		const result = evolve(NotesV1, (e) => e.result("add", int()));
		expect(() =>
			checkAccepts(result, { 1: { methods: { add: { result: (current) => String(current) } } } }),
		).not.toThrow();
		// @ts-expect-error: the result mapping is missing
		expect(() => checkAccepts(result, { 1: { methods: { add: {} } } })).toThrow(
			"notes accepts[1].methods.add.result: missing mapping",
		);

		const both = evolve(NotesV1, (e) => e.method("add", NoteV2, int()));
		const accepts: AcceptsTable<typeof both> = {
			1: { methods: { add: { args: (old) => ({ ...old, tag: "" }), result: (current) => String(current) } } },
		};
		expect(() => checkAccepts(both, accepts)).not.toThrow();
		// @ts-expect-error: both sides changed
		expect(() => checkAccepts(both, { 1: { methods: { add: { args: (old) => ({ ...old, tag: "" }) } } } })).toThrow(
			"notes accepts[1].methods.add.result: missing mapping",
		);
	});

	it("a removed method takes a call replacement or refuses", () => {
		const v2 = evolve(NotesV1, (e) => e.removeMethod("clear"));
		const call = async (args: null) => args;
		expect(() => checkAccepts(v2, { 1: { methods: { clear: { call } } } })).not.toThrow();
		expect(() => checkAccepts(v2, { 1: { methods: { clear: "refuse" } } })).not.toThrow();
		// @ts-expect-error: a removed method has no args mapping
		expect(() => checkAccepts(v2, { 1: { methods: { clear: { args: (old) => old } } } })).toThrow(
			'notes accepts[1].methods.clear: expected { call } or "refuse"',
		);
		// @ts-expect-error: the removed method needs a replacement or a refusal
		expect(() => checkAccepts(v2, { 1: {} })).toThrow("notes accepts[1].methods.clear: missing mapping");
	});

	it("a method removed and added again counts as changed on both sides", () => {
		const v2 = evolve(NotesV1, (e) => e.removeMethod("add").addMethod("add", Note, str()));
		expect(() =>
			checkAccepts(v2, { 1: { methods: { add: { args: (old) => old, result: (r) => r } } } }),
		).not.toThrow();
		expect(() => checkAccepts(v2, { 1: { methods: { add: "refuse" } } })).not.toThrow();
	});

	it("call and refuse are also allowed for changed methods", () => {
		const v2 = evolve(NotesV1, (e) => e.args("add", NoteV2));
		expect(() => checkAccepts(v2, { 1: { methods: { add: { call: async (old) => old.text } } } })).not.toThrow();
		expect(() => checkAccepts(v2, { 1: { methods: { add: "refuse" } } })).not.toThrow();
		expect(() =>
			// @ts-expect-error: call cannot be combined with args
			checkAccepts(v2, { 1: { methods: { add: { call: async () => "", args: (old) => ({ ...old, tag: "" }) } } } }),
		).toThrow('notes accepts[1].methods.add: expected { call } or "refuse"');
		// @ts-expect-error: call returns the old result type
		checkAccepts(v2, { 1: { methods: { add: { call: async () => 1 } } } });
	});

	it("a replacement gets the object's current methods and state members, typed by the current version", () => {
		const v2 = evolve(NotesV1, (e) => e.removeMethod("add").addMethod("append", NoteV2, int()));
		const accepts: AcceptsTable<typeof v2> = {
			1: {
				methods: {
					add: {
						call: async (old, ctx, current) => {
							expectTypeOf(current.notes).toEqualTypeOf<Watchable<{ text: string }[]>>();
							// Given by the tick `owner`: there only while the caller is granted it.
							expectTypeOf(current.count).toEqualTypeOf<Watchable<number> | undefined>();
							expectTypeOf(current.clear).toEqualTypeOf<((context: typeof ctx) => Promise<null>) | undefined>();
							// Its methods take the call's own context, as they run with it.
							await current.clear?.(ctx);
							// @ts-expect-error: another context than the call's (the factory's methods run with the handler's)
							await current.clear?.(withCancel(ctx).context);
							// @ts-expect-error: append takes the current version's arguments
							void current.append({ text: old.text }, ctx);
							// @ts-expect-error: the current version has no method "add"
							void current.add;
							return String(await current.append({ ...old, tag: "v1" }, ctx));
						},
					},
				},
			},
		};
		expect(() => checkAccepts(v2, accepts)).not.toThrow();
	});

	it("a changed method's replacement gets the current members too", () => {
		const v2 = evolve(NotesV1, (e) => e.args("add", NoteV2));
		const accepts: AcceptsTable<typeof v2> = {
			1: { methods: { add: { call: (old, ctx, current) => current.add({ ...old, tag: "v1" }, ctx) } } },
		};
		expect(() => checkAccepts(v2, accepts)).not.toThrow();
	});

	it("added methods need nothing, given ones too", () => {
		const v2 = evolve(NotesV1, (e) =>
			e
				.addMethod("reset", nul(), nul())
				.addMethod("lock", nul(), nul())
				.addTick("locker", { gives: ["lock"] }),
		);
		expect(checkAccepts(v2, { 1: {} }).versions).toHaveLength(1);
		// @ts-expect-error: unnecessary mapping
		expect(() => checkAccepts(v2, { 1: { methods: { reset: "refuse" } } })).toThrow(
			"notes accepts[1].methods.reset: unnecessary mapping",
		);
	});

	it("refuses wrong shapes", () => {
		const v2 = evolve(NotesV1, (e) => e.args("add", NoteV2));
		expect(() => checkUntyped(v2, { 1: { methods: { add: { args: 1 } } } })).toThrow(
			"notes accepts[1].methods.add.args: expected a function",
		);
		expect(() => checkUntyped(v2, { 1: { methods: { add: { args: () => 0, extra: 1 } } } })).toThrow(
			'notes accepts[1].methods.add: unknown key "extra"',
		);
		expect(() => checkUntyped(v2, { 1: { methods: { add: { args: () => 0 } } }, other: 1 })).toThrow(
			"notes accepts[other]: not an older version",
		);
		expect(() => checkUntyped(v2, { 1: { methods: { add: { args: () => 0 } }, extra: {} } })).toThrow(
			'notes accepts[1]: unknown key "extra"',
		);
		expect(() => checkUntyped(v2, null)).toThrow("notes accepts: expected an object");
	});
});

describe("a keyed member's key kind changed", () => {
	it("is only refused: a value mapping cannot map keys", () => {
		const Session = hostKind("session", { id: str() });
		const Store = local("store", { version: 1, params: {}, members: { notes: keyed(Note) } });
		const V2 = evolve(Store, (e) => e.keyed("notes", Note, Session));
		expect(checkAccepts(V2, { 1: { keyed: { notes: "refuse" } } }).versions).toHaveLength(1);
		expect(() => checkUntyped(V2, { 1: { keyed: { notes: (value: unknown) => value } } })).toThrow(
			"its key kind changed",
		);
		expect(V2.fingerprint).not.toBe(Store.fingerprint);
	});
});

describe("keyed mappings (slice 7b)", () => {
	const Store = local("store", { version: 1, params: {}, members: { notes: keyed(Note), drafts: keyed(Note) } });
	const V2 = evolve(Store, (e) => e.keyed("notes", NoteV2).removeKeyed("drafts"));

	it("needs a function or refuse for a changed keyed member, refuse for a removed one", () => {
		expect(checkAccepts(V2, { 1: { keyed: { notes: toV1, drafts: "refuse" } } }).versions).toHaveLength(1);
		expect(checkAccepts(V2, { 1: { keyed: { notes: "refuse", drafts: "refuse" } } }).versions).toHaveLength(1);
		expect(() => checkUntyped(V2, { 1: { keyed: { notes: toV1 } } })).toThrow(
			"accepts[1].keyed.drafts: missing mapping",
		);
		expect(() => checkUntyped(V2, { 1: { keyed: { notes: toV1, drafts: toV1 } } })).toThrow(
			'accepts[1].keyed.drafts: expected "refuse"',
		);
		expect(() => checkUntyped(Store, {})).not.toThrow();
	});
});

describe("versions", () => {
	it("refuses unknown versions and the current version", () => {
		const v2 = evolve(NotesV1, (e) => e);
		// @ts-expect-error: version 3 does not exist
		expect(() => checkAccepts(v2, { 3: {} })).toThrow("notes accepts[3]: not an older version");
		// @ts-expect-error: version 2 is current
		expect(() => checkAccepts(v2, { 2: {} })).toThrow("notes accepts[2]: not an older version");
		expect(checkAccepts(v2, {})).toEqual({ versions: [] });
	});

	it("maps directly over several versions: every edit after the accepted version counts", () => {
		const v2 = evolve(NotesV1, (e) => e.args("add", NoteV2));
		const v3 = evolve(v2, (e) => e.result("add", int()).removeState("count"));
		const accepts: AcceptsTable<typeof v3> = {
			1: {
				state: { count: "refuse" },
				methods: { add: { args: (old) => ({ ...old, tag: "" }), result: (current) => String(current) } },
			},
			2: {
				state: { count: (state) => state.notes.length },
				methods: { add: { result: (r) => `${r}` } },
			},
		};
		expect(checkAccepts(v3, accepts).versions).toEqual([
			{ version: 1, fingerprint: NotesV1.fingerprint },
			{ version: 2, fingerprint: v2.fingerprint },
		]);
		const fromV1 = {
			state: { count: "refuse" },
			methods: { add: { result: (r: number) => `${r}` } },
		} as const;
		// @ts-expect-error: from v1, args changed too
		expect(() => checkAccepts(v3, { 1: fromV1 })).toThrow("notes accepts[1].methods.add.args: missing mapping");
	});

	it("never calls a mapping", () => {
		const v2 = evolve(NotesV1, (e) => e.args("add", NoteV2).removeMethod("clear").state("count", str()));
		const mappings = { args: vi.fn(), call: vi.fn(), count: vi.fn() };
		checkUntyped(v2, {
			1: {
				state: { count: mappings.count },
				methods: { add: { args: mappings.args }, clear: { call: mappings.call } },
			},
		});
		expect(Object.values(mappings).map((mapping) => mapping.mock.calls.length)).toEqual([0, 0, 0]);
	});

	it("local tables are flat too", () => {
		const v1 = local("info", { version: 1, params: {}, members: { title: str(), save: method(str()) } });
		const v2 = evolve(v1, (e) => e.state("title", int()).args("save", int()));
		const accepts: AcceptsTable<typeof v2> = {
			1: { state: { title: (current) => String(current) }, methods: { save: { args: (old) => old.length } } },
		};
		expect(() => checkAccepts(v2, accepts)).not.toThrow();
		expect(() =>
			checkUntyped(v2, { 1: { state: { title: String, members: String }, methods: { save: "refuse" } } }),
		).toThrow("info accepts[1].state.members: unnecessary mapping");
	});
});

describe('event mappings (decision "Events: fire-and-forget members")', () => {
	const Sample = obj({ y: int() });
	const Timed = obj({ y: int(), t: int() });
	const MatchV1 = remote("match", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		events: { paddle: Sample, ball: Sample },
		ticks: { catcher: { gives: ["ball"] } },
	});

	it("need a function or refuse for a changed event member", () => {
		const v2 = evolve(MatchV1, (e) => e.event("paddle", Timed));
		const accepts: AcceptsTable<typeof v2> = { 1: { events: { paddle: ({ y }) => ({ y }) } } };
		expect(checkAccepts(v2, accepts).versions).toHaveLength(1);
		expect(checkAccepts(v2, { 1: { events: { paddle: "refuse" } } }).versions).toHaveLength(1);
		// @ts-expect-error: the changed member needs a mapping
		expect(() => checkAccepts(v2, { 1: {} })).toThrow("match accepts[1].events.paddle: missing mapping");
		expect(() => checkUntyped(v2, { 1: { events: { paddle: 1 } } })).toThrow(
			'match accepts[1].events.paddle: expected a function or "refuse"',
		);
		expect(() => checkUntyped(v2, { 1: { events: { paddle: "refuse", ball: "refuse" } } })).toThrow(
			"match accepts[1].events.ball: unnecessary mapping",
		);
	});

	it("need nothing for a removed or an added event member; a re-added one counts as changed", () => {
		const removed = evolve(MatchV1, (e) => e.removeEvent("ball").addEvent("serve", Sample));
		expect(checkAccepts(removed, {}).versions).toEqual([]);
		expect(checkAccepts(removed, { 1: {} }).versions).toHaveLength(1);
		expect(() => checkUntyped(removed, { 1: { events: { ball: () => null } } })).toThrow(
			"match accepts[1].events.ball: unnecessary mapping",
		);
		const readded = evolve(removed, (e) => e.addEvent("ball", Timed).changeTick("catcher", { gives: ["ball"] }));
		expect(() => checkUntyped(readded, { 1: {} })).toThrow("match accepts[1].events.ball: missing mapping");
		expect(checkAccepts(readded, { 1: { events: { ball: ({ y }) => ({ y }) } } }).versions).toHaveLength(1);
	});

	it("need an identity mapping for a no-op edit (by edit, never by schema)", () => {
		const v2 = evolve(MatchV1, (e) => e.event("paddle", Sample));
		expect(() => checkUntyped(v2, { 1: {} })).toThrow("match accepts[1].events.paddle: missing mapping");
		expect(checkAccepts(v2, { 1: { events: { paddle: (value) => value } } }).versions).toHaveLength(1);
	});

	it("are flat in a local contract", () => {
		const v1 = local("store", { version: 1, params: {}, members: { paddle: event(Sample) } });
		const v2 = evolve(v1, (e) => e.event("paddle", Timed));
		const accepts: AcceptsTable<typeof v2> = { 1: { events: { paddle: ({ y }) => ({ y }) } } };
		expect(checkAccepts(v2, accepts).versions).toHaveLength(1);
		expect(() => checkUntyped(v2, { 1: { events: { members: { paddle: String } } } })).toThrow(
			"store accepts[1].events.members: unnecessary mapping",
		);
	});
});
