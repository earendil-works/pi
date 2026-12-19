import { describe, expect, expectTypeOf, it } from "vitest";
import type { AmbiguousTicks, GivesAsLiteral } from "../../src/contracts/declare.ts";
import {
	type AdmittedOf,
	arr,
	bool,
	bytes,
	type Contract,
	type EventMember,
	event,
	evolve,
	type FollowedName,
	type GrantedName,
	hostKind,
	type Implementation,
	int,
	keyed,
	type ListOf,
	listOf,
	local,
	method,
	type NamedQuery,
	obj,
	queries,
	remote,
	str,
	type TickDeclaration,
	type TickName,
	ticksOf,
	whileFollowed,
} from "../../src/contracts/index.ts";
import { contractData, currentMembers, currentVersion } from "../../src/contracts/internal.ts";
import type { MessageData } from "../../src/data/index.ts";
import type { Reference } from "../../src/host/index.ts";
import { defineMessages } from "../../src/surfaces/index.ts";
import type { Watchable } from "../../src/watch.ts";
import { tickLabel, tickOf } from "../support.ts";

const Note = obj({ text: str() });

const Server = hostKind("server");

const hostAddress = () => Server();

/** Declares through an untyped door, as a JavaScript caller would. */
const untyped = {
	remote: remote as (name: unknown, declaration: unknown) => { readonly fingerprint: string },
	local: local as (name: unknown, declaration: unknown) => { readonly fingerprint: string },
};

describe("declaration checks", () => {
	it("accept a remote and a local declaration", () => {
		const Notes = remote("notes", {
			version: 1,
			params: { session: str() },
			hostAddress,
			state: { notes: arr(Note) },
			methods: { add: method(Note, str()), clear: method() },
			ticks: { write: { label: tickLabel("write"), gives: ["add", "clear"] }, export: {} },
		});
		expect(Notes).toMatchObject({ kind: "remote", name: "notes", version: 1 });
		expect(Notes.fingerprint).toMatch(/^[0-9a-f]{16}$/);
		const Info = local("app.session-info", {
			version: 3,
			params: {},
			members: { init: obj({ title: str() }), clear: method() },
		});
		expect(Info).toMatchObject({ kind: "local", name: "app.session-info", version: 3 });
	});

	// Each case declares a valid `hostAddress` unless it checks that one, so the check it names is the one reached.
	it.each([
		["empty name", "", { version: 1, params: {}, hostAddress }, 'A contract name "": expected lowercase'],
		["name not a string", 1, { version: 1, params: {}, hostAddress }, "A contract name 1: expected lowercase"],
		["an uppercase name", "Notes", { version: 1, params: {}, hostAddress }, "expected lowercase"],
		["a name with a colon", "a:b", { version: 1, params: {}, hostAddress }, "expected lowercase"],
		["version zero", "n", { version: 0, params: {}, hostAddress }, "n.version: expected a positive integer"],
		["fractional version", "n", { version: 1.5, params: {}, hostAddress }, "n.version: expected a positive integer"],
		["unsafe version", "n", { version: 2 ** 53, params: {}, hostAddress }, "n.version: expected a positive integer"],
		["unknown declaration key", "n", { version: 1, params: {}, hostAddress, place: "x" }, 'n: unknown key "place"'],
		[
			"a host address that is no function",
			"n",
			{ version: 1, params: {}, hostAddress: "x" },
			"n.hostAddress: expected a function of the params",
		],
		["no host address", "n", { version: 1, params: {} }, "n.hostAddress: expected a function of the params"],
		["variants", "n", { version: 1, params: {}, hostAddress, variants: {} }, 'n: unknown key "variants"'],
		["missing params", "n", { version: 1, hostAddress }, "n.params: expected an object"],
		[
			"members, a local contract's key",
			"n",
			{ version: 1, params: {}, hostAddress, members: {} },
			'n: unknown key "members"',
		],
		[
			"flags, gone for ticks (D149)",
			"n",
			{ version: 1, params: {}, hostAddress, flags: {} },
			'n: unknown key "flags"',
		],
		[
			"a tick labelled by a number",
			"n",
			{ version: 1, params: {}, hostAddress, ticks: { export: { label: 1 } } },
			"n.ticks.export.label: expected a message ({ namespace, key, params })",
		],
		[
			"a tick labelled by text, no message",
			"n",
			{ version: 1, params: {}, hostAddress, ticks: { export: { label: "Export" } } },
			"n.ticks.export.label: expected a message ({ namespace, key, params })",
		],
		[
			"a tick that is no object",
			"n",
			{ version: 1, params: {}, hostAddress, ticks: { export: "Export" } },
			"n.ticks.export: expected an object",
		],
		[
			"an unknown key in a tick",
			"n",
			{ version: 1, params: {}, hostAddress, ticks: { export: { for: "people" } } },
			'n.ticks.export: unknown key "for"',
		],
		[
			"gives that is no list of names",
			"n",
			{ version: 1, params: {}, hostAddress, ticks: { export: { gives: "x" } } },
			"n.ticks.export.gives: expected a list of member and tick names",
		],
		[
			"a schema under methods",
			"n",
			{ version: 1, params: {}, hostAddress, methods: { m: str() } },
			"n.methods.m: expected method(...)",
		],
		[
			"a method under state",
			"n",
			{ version: 1, params: {}, hostAddress, state: { s: method() } },
			"n.state.s: a method belongs in methods",
		],
	])("remote refuses %s", (_case, name, declaration, message) => {
		expect(() => untyped.remote(name, declaration)).toThrow(message);
	});

	// A schema is checked at its snapshot's first read (its contract's fingerprint, a binding, a value's check), not at
	// its declaration: a facet declares every contract of the files it imports and binds a few.
	it.each([
		["bad state schema", { state: { s: { not: {} } } }, 'n.state.s: unsupported keyword "not"'],
		[
			"open arguments",
			{ methods: { m: method({ type: "object", properties: {} }) } },
			"n.methods.m.args: argument objects must be closed",
		],
		[
			"bad result",
			{ methods: { m: method(undefined, { not: {} }) } },
			'n.methods.m.result: unsupported keyword "not"',
		],
	])("remote refuses %s at its first read", (_case, members, message) => {
		const declared = untyped.remote("n", { version: 1, params: {}, hostAddress, ...members });
		expect(() => declared.fingerprint).toThrow(message);
		expect(() => declared.fingerprint).toThrow(message);
	});

	it.each([
		["unknown key", { version: 1, params: {}, members: {}, variants: {} }, 'i: unknown key "variants"'],
		["a host address", { version: 1, params: {}, members: {}, hostAddress }, 'i: unknown key "hostAddress"'],
	])("local refuses %s", (_case, declaration, message) => {
		expect(() => untyped.local("i", declaration)).toThrow(message);
	});

	it.each([
		["bad member schema", { s: { not: {} } }, 'i.members.s: unsupported keyword "not"'],
		[
			"open arguments",
			{ m: method({ type: "object", properties: {} }) },
			"i.members.m.args: argument objects must be closed",
		],
	])("local refuses %s at its first read", (_case, members, message) => {
		const declared = untyped.local("i", { version: 1, params: {}, members });
		expect(() => declared.fingerprint).toThrow(message);
	});

	it("refuse a remote declaration without a host address at the type level", () => {
		expect(() =>
			// @ts-expect-error: every remote type declares its host address
			remote("n", { version: 1, params: {} }),
		).toThrow("n.hostAddress: expected a function of the params");
	});

	it("does not check state for closed objects", () => {
		expect(() =>
			local("i", {
				version: 1,
				params: {},
				members: { s: { type: "object", properties: { a: str() }, required: ["a"] } },
			}),
		).not.toThrow();
	});
});

describe("admission (slice 14 §2.1)", () => {
	const members = { state: { n: int() } };

	it("is typed by its schema with granted and never part of the fingerprint", () => {
		const Plain = remote("doc", { version: 1, params: {}, hostAddress, ...members });
		const Admitted = remote("doc", {
			version: 1,
			params: {},
			hostAddress,
			admission: obj({ mode: str() }),
			...members,
		});
		expect(Admitted.fingerprint).toBe(Plain.fingerprint);
		expectTypeOf<AdmittedOf<typeof Admitted>>().toEqualTypeOf<
			{ mode: string } & { readonly granted: ReadonlySet<never> }
		>();
		expectTypeOf<AdmittedOf<typeof Plain>>().toEqualTypeOf<never>();
		const other = remote("doc", { version: 1, params: {}, hostAddress, admission: obj({ mode: int() }), ...members });
		// Its own fingerprint, which a reload's staging compares.
		expect(contractData(Admitted).admission?.fingerprint).not.toBe(contractData(other).admission?.fingerprint);
		expect(contractData(Plain).admission).toBe(undefined);
	});

	it("is JSON, an object without granted, and belongs to remote contracts", () => {
		const declaration = { version: 1, params: {}, hostAddress, ...members };
		expect(() => untyped.remote("doc", { ...declaration, admission: obj({ data: bytes() }) })).toThrow(
			"doc.admission: an admission's value is JSON only (no bytes())",
		);
		expect(() => untyped.remote("doc", { ...declaration, admission: str() })).toThrow(
			"doc.admission: an admission's data is an obj(...)",
		);
		expect(() => untyped.remote("doc", { ...declaration, admission: obj({ granted: str() }) })).toThrow(
			'doc.admission: "granted" is Chord\'s',
		);
		expect(() => untyped.local("doc", { version: 1, params: {}, members: {}, admission: obj({}) })).toThrow(
			'doc: unknown key "admission"',
		);
	});

	it("is replaced by evolve's admission(schema), the last edit of a version; the wire fingerprint stays an edit's", () => {
		const V1 = remote("doc", { version: 1, params: {}, hostAddress, admission: obj({ mode: str() }), ...members });
		const V2 = evolve(V1, (e) => e.addState("m", int()));
		const V3 = evolve(V2, (e) => e.admission(obj({ mode: str(), since: int() })));
		expectTypeOf<AdmittedOf<typeof V2>>().toEqualTypeOf<
			{ mode: string } & { readonly granted: ReadonlySet<never> }
		>();
		expectTypeOf<AdmittedOf<typeof V3>>().toEqualTypeOf<
			{ mode: string; since: number } & { readonly granted: ReadonlySet<never> }
		>();
		// Carried over unchanged by an edit that is not its own.
		expect(contractData(V2).admission).toBe(contractData(V1).admission);
		expect(contractData(V3).admission?.fingerprint).not.toBe(contractData(V1).admission?.fingerprint);
		// A version whose only edit is its admission has the previous version's members.
		expect(V3.fingerprint).toBe(V2.fingerprint);
		const Gained = evolve(remote("doc", { version: 1, params: {}, hostAddress, ...members }), (e) =>
			e.admission(obj({ mode: str() })),
		);
		expectTypeOf<AdmittedOf<typeof Gained>>().toEqualTypeOf<
			{ mode: string } & { readonly granted: ReadonlySet<never> }
		>();
		expect(contractData(Gained).admission).not.toBe(undefined);
	});
});

describe("ticks (D149)", () => {
	const Change = obj({ seq: int(), by: str() });
	// The plugin's catalog (its `messages.ts`): a tick's label is one of its messages.
	const messages = defineMessages("canvas", { en: { tickDraw: "Draw", tickExport: "Export as image" } });
	const Canvas = remote("canvas.board", {
		version: 1,
		params: { canvas: str() },
		hostAddress,
		state: { shapes: arr(Note), history: arr(Change) },
		events: { motion: obj({ x: int() }), reported: obj({ by: str() }) },
		methods: { point: method(int()), add: method(Note, str()), clear: method() },
		ticks: {
			draw: { label: messages.message("tickDraw"), gives: ["add", "history"] },
			export: { label: messages.message("tickExport") },
			moderate: { gives: ["clear", "reported", "export", "draw"] },
		},
	});

	it("record the ticks sorted, each with its closure and the members it gives, and the members ticks give", () => {
		const version = currentVersion(Canvas);
		expect(version.tickNames).toEqual(["draw", "export", "moderate"]);
		expect(tickOf(Canvas, "moderate")).toEqual({
			name: "moderate",
			label: undefined,
			gives: ["clear", "draw", "export", "reported"],
			closure: ["draw", "export", "moderate"],
			members: ["add", "clear", "history", "reported"],
		});
		expect(tickOf(Canvas, "export")).toMatchObject({ gives: [], closure: ["export"], members: [] });
		expect([...version.grantable].sort()).toEqual(["add", "clear", "history", "reported"]);
		// The wire's names: ticks and the members they give, sorted.
		expect(version.grants).toEqual(["add", "clear", "draw", "export", "history", "moderate", "reported"]);
		// A given member is a member like any other: its kind and schema as declared.
		expect([...currentMembers(Canvas).state.keys()]).toEqual(["shapes", "history"]);
	});

	it("list the current ticks with their labels and what they give (ticksOf)", () => {
		expect(ticksOf(Canvas).map(({ name, label, gives }) => ({ name, label, gives }))).toEqual([
			{ name: "draw", label: { namespace: "canvas", key: "tickDraw", params: [] }, gives: ["add", "history"] },
			{ name: "export", label: { namespace: "canvas", key: "tickExport", params: [] }, gives: [] },
			{ name: "moderate", label: undefined, gives: ["clear", "draw", "export", "reported"] },
		]);
	});

	it("type TickName, GrantedName (ticks and the members they give) and the admitted value", () => {
		expectTypeOf<TickName<typeof Canvas>>().toEqualTypeOf<"draw" | "export" | "moderate">();
		type Granted = "draw" | "export" | "moderate" | "add" | "history" | "clear" | "reported";
		expectTypeOf<GrantedName<typeof Canvas>>().toEqualTypeOf<Granted>();
		expectTypeOf<AdmittedOf<typeof Canvas>>().toEqualTypeOf<unknown & { readonly granted: ReadonlySet<Granted> }>();
		type Factory = Implementation<typeof Canvas>;
		// Given state and events are builders; given methods are functions as any.
		expectTypeOf<Factory["history"]>().toEqualTypeOf<() => Watchable<{ seq: number; by: string }[]>>();
		expectTypeOf<Factory["reported"]>().toEqualTypeOf<() => EventMember<{ by: string }>>();
		expectTypeOf<Factory["shapes"]>().toEqualTypeOf<Watchable<{ text: string }[]>>();
	});

	// Found by the reviews of rounds 1 and 2 (Astra; D183): the types must say exactly which members a tick gives, as a
	// provider returns a builder for exactly those.
	it("type exactly what a tick gives: absent or undefined gives nothing, a literal tuple its names", () => {
		const shapes = { photo: str(), title: str() };
		const listed = ["photo"] as const;
		const satisfied = { gives: ["photo"] } as const satisfies TickDeclaration<"photo">;
		const Absent = remote("app.absent", { version: 1, params: {}, hostAddress, state: shapes, ticks: { show: {} } });
		const Undefined = remote("app.undefined", {
			version: 1,
			params: {},
			hostAddress,
			state: shapes,
			ticks: { show: { gives: undefined } },
		});
		const Inline = remote("app.inline", {
			version: 1,
			params: {},
			hostAddress,
			state: shapes,
			ticks: { show: { gives: ["photo"] } },
		});
		const AsConst = remote("app.const", {
			version: 1,
			params: {},
			hostAddress,
			state: shapes,
			ticks: { show: { gives: listed } },
		});
		const Satisfies = remote("app.satisfies", {
			version: 1,
			params: {},
			hostAddress,
			state: shapes,
			ticks: { show: satisfied },
		});
		for (const plain of [Absent, Undefined]) expect([...currentVersion(plain).grantable]).toEqual([]);
		for (const given of [Inline, AsConst, Satisfies]) expect([...currentVersion(given).grantable]).toEqual(["photo"]);
		expectTypeOf<Implementation<typeof Absent>["photo"]>().toEqualTypeOf<Watchable<string>>();
		expectTypeOf<Implementation<typeof Undefined>["photo"]>().toEqualTypeOf<Watchable<string>>();
		expectTypeOf<Implementation<typeof Inline>["photo"]>().toEqualTypeOf<() => Watchable<string>>();
		expectTypeOf<Implementation<typeof AsConst>["photo"]>().toEqualTypeOf<() => Watchable<string>>();
		expectTypeOf<Implementation<typeof Satisfies>["photo"]>().toEqualTypeOf<() => Watchable<string>>();
		expectTypeOf<Implementation<typeof Satisfies>["title"]>().toEqualTypeOf<Watchable<string>>();
		const read = (ref: Reference<typeof Satisfies>, plain: Reference<typeof Absent>) => {
			// @ts-expect-error a given member may be absent: its reader checks it
			ref.photo.value;
			return plain.photo.value;
		};
		expect(read).toBeTypeOf("function");
	});

	it("refuse in the types a tick whose gives they cannot read: optional, widened, a TickDeclaration variable, a union", () => {
		const shapes = { photo: str() };
		const annotated: TickDeclaration<"photo"> = { gives: ["photo"] };
		const empty: TickDeclaration<"photo"> = {};
		const widened: "photo"[] = ["photo"];
		const declare = (name: string, ticks: object) =>
			untyped.remote(name, { version: 1, params: {}, hostAddress, state: shapes, ticks }) as Contract;
		expect(() => {
			remote("app.annotated", {
				version: 1,
				params: {},
				hostAddress,
				state: shapes,
				// @ts-expect-error gives optional in its type: it may give `photo` or not
				ticks: { show: annotated },
			});
			remote("app.empty", {
				version: 1,
				params: {},
				hostAddress,
				state: shapes,
				// @ts-expect-error the same type, holding no gives at runtime
				ticks: { show: empty },
			});
			remote("app.widened", {
				version: 1,
				params: {},
				hostAddress,
				state: shapes,
				// @ts-expect-error a widened list may hold any of its names
				ticks: { show: { gives: widened } },
			});
		}).not.toThrow();
		// Found by the review of round 3 (Astra, Opus S1): a union passed the check, as a tuple of the right length.
		const unions = { photo: str(), title: str() };
		const choose = (photo: boolean) => (photo ? "photo" : "title");
		const flip = choose(true) === "photo";
		const slot = { gives: [choose(true)] } as const;
		const tuples = { gives: flip ? (["photo"] as const) : (["title"] as const) };
		const alternatives = flip ? ({ gives: ["photo"] } as const) : ({ gives: ["title"] } as const);
		expect(() => {
			remote("app.slot", {
				version: 1,
				params: {},
				hostAddress,
				state: unions,
				// @ts-expect-error a slot that may be either name
				ticks: { show: slot },
			});
			remote("app.tuples", {
				version: 1,
				params: {},
				hostAddress,
				state: unions,
				// @ts-expect-error a union of tuples gives one or the other
				ticks: { show: tuples },
			});
			remote("app.alternatives", {
				version: 1,
				params: {},
				hostAddress,
				state: unions,
				// @ts-expect-error a union of declarations, the same
				ticks: { show: alternatives },
			});
		}).not.toThrow();
		// Found by the review of round 4 (Astra): a union whose alternatives overlap (one assignable to the other) and a
		// union of whole tick tables passed, the first as `IsUnion` answered `boolean`, the second checked table by table.
		type Tagged = { readonly label: MessageData<"test", "show"> };
		type Show = Tagged | (Tagged & { readonly gives: readonly ["photo"] });
		const definition = (flag: boolean): Show =>
			flag ? { label: tickLabel("show") } : { label: tickLabel("show"), gives: ["photo"] };
		const byFlag = (flag: boolean) =>
			flag ? ({ show: { gives: ["photo"] } } as const) : ({ show: { gives: ["title"] } } as const);
		type Tables = ReturnType<typeof byFlag>;
		type None = Record<never, never>;
		const refused = (() => {
			const overlapping = remote("app.overlapping", {
				version: 1,
				params: {},
				hostAddress,
				state: unions,
				// @ts-expect-error a union of declarations, one assignable to the other
				ticks: { show: definition(true) },
			});
			const tables = remote<"app.tables", None, 1, typeof unions, None, None, Tables>("app.tables", {
				version: 1,
				params: {},
				hostAddress,
				state: unions,
				// @ts-expect-error a union of tick tables, each giving another member
				ticks: byFlag(true),
			});
			return [overlapping, tables];
		})();
		// The checked input of a union of tables carries the guidance as each tick's `gives`, a type parameter of
		// `AmbiguousTicks`, so TypeScript prints the sentence in the error (review of round 5, Astra).
		type CheckedTables = NonNullable<
			Parameters<typeof remote<"app.tables", None, 1, typeof unions, None, None, Tables>>[1]["ticks"]
		>;
		expectTypeOf<CheckedTables>().toMatchTypeOf<AmbiguousTicks<GivesAsLiteral>>();
		expectTypeOf<AmbiguousTicks<"hint">[string]["gives"]>().toEqualTypeOf<"hint">();
		// What runs gives one alternative: no member for the first, `photo` alone for the second, where the types would
		// have demanded builders for `photo` and for `title`.
		expect(refused.map((declared) => [...currentVersion(declared).grantable])).toEqual([[], ["photo"]]);
		// Several names, each a slot of its own, stay accepted.
		const Both = remote("app.both", {
			version: 1,
			params: {},
			hostAddress,
			state: unions,
			ticks: { show: { gives: ["photo", "title"] } },
		});
		expectTypeOf<Implementation<typeof Both>["title"]>().toEqualTypeOf<() => Watchable<string>>();
		// At runtime they declare as written: what the types refuse is only what they cannot tell.
		expect([...currentVersion(declare("app.runtime", { show: empty })).grantable]).toEqual([]);
	});

	// D183 condition 4 (and the review of round 3, Astra): a generic wrapper keeps the literals with a `const` type
	// parameter and keeps the check by typing its input as `remote`'s checked one.
	it("let a generic wrapper pass ticks through a const type parameter typed as remote's checked input", () => {
		const shapes = { photo: str() };
		type None = Record<never, never>;
		type Checked<D extends TickDeclaration<"photo">> = NonNullable<
			Parameters<typeof remote<"app.wrapped", None, 1, typeof shapes, None, None, { show: D }>>[1]["ticks"]
		>;
		const wrapped = <const D extends TickDeclaration<"photo">>(ticks: Checked<D>) =>
			remote<"app.wrapped", None, 1, typeof shapes, None, None, { show: D }>("app.wrapped", {
				version: 1,
				params: {},
				hostAddress,
				state: shapes,
				ticks,
			});
		const Wrapped = wrapped({ show: { gives: ["photo"] } });
		expectTypeOf<Implementation<typeof Wrapped>["photo"]>().toEqualTypeOf<() => Watchable<string>>();
		const annotated: TickDeclaration<"photo"> = { gives: ["photo"] };
		// @ts-expect-error the wrapper refuses an optional gives, as `remote` does
		expect(() => wrapped({ show: annotated })).not.toThrow();
	});

	it("take a tick's label as a message of the plugin's catalog, its key checked against the catalog", () => {
		expectTypeOf(messages.message("tickExport")).toEqualTypeOf<MessageData<"canvas", "tickExport">>();
		// @ts-expect-error a key the catalog has not
		messages.message("tickImport");
		const labelledByText = () =>
			remote("canvas.text", {
				version: 1,
				params: {},
				hostAddress,
				// @ts-expect-error a label is a message, not its text
				ticks: { export: { label: "Export as image" } },
			});
		expect(labelledByText).toThrow("canvas.text.ticks.export.label: expected a message");
	});

	it("put the ticks and what they give in the fingerprint, not the labels nor the order of gives", () => {
		const declare = (ticks: unknown) =>
			untyped.remote("canvas.board", {
				version: 1,
				params: {},
				hostAddress,
				state: { history: arr(Change), shapes: arr(Note) },
				ticks,
			}) as { readonly fingerprint: string };
		const plain = declare({}).fingerprint;
		const given = declare({ read: { gives: ["history"] } }).fingerprint;
		const both = declare({ read: { gives: ["history", "shapes"] } }).fingerprint;
		const reordered = declare({ read: { gives: ["shapes", "history"] } }).fingerprint;
		const renamed = declare({ see: { gives: ["history"] } }).fingerprint;
		const own = declare({ read: { gives: ["history"] }, export: {} }).fingerprint;
		const labelled = declare({ read: { label: tickLabel("read"), gives: ["history"] } }).fingerprint;
		const parameterized = declare({ read: { label: { ...tickLabel("read"), params: [1] }, gives: ["history"] } });
		expect(new Set([plain, given, both, renamed, own]).size).toBe(5);
		expect([reordered, labelled, parameterized.fingerprint]).toEqual([both, given, given]);
	});

	it("refuse unknown names, a name given twice and cycles through ticks", () => {
		const declare = (ticks: unknown) => () =>
			untyped.remote("n", { version: 1, params: {}, hostAddress, methods: { add: method() }, ticks });
		expect(declare({ write: { gives: ["ad"] } })).toThrow('n.ticks.write.gives: "ad" is no member or tick');
		expect(declare({ write: { gives: ["add", "add"] } })).toThrow('n.ticks.write.gives: "add" is named twice');
		expect(declare({ write: { gives: ["write"] } })).toThrow("n.ticks.write.gives: a cycle of ticks (write → write)");
		expect(declare({ a: { gives: ["b"] }, b: { gives: ["a"] } })).toThrow(
			"n.ticks.b.gives: a cycle of ticks (a → b → a)",
		);
		expect(declare({ a: { gives: ["b"] }, b: { gives: ["c", "add"] }, c: { gives: ["a"] } })).toThrow(
			"a cycle of ticks (a → b → c → a)",
		);
		// A diamond is no cycle.
		expect(
			declare({ a: { gives: ["b", "c"] }, b: { gives: ["d"] }, c: { gives: ["d"] }, d: { gives: ["add"] } }),
		).not.toThrow();
		expect(() =>
			remote("n", {
				version: 1,
				params: {},
				hostAddress,
				methods: { add: method() },
				// @ts-expect-error a name that is no member or tick
				ticks: { write: { gives: ["ad"] } },
			}),
		).toThrow('"ad" is no member or tick');
	});

	it("refuse a name that is a member and a tick, and reserved names, at the type level and at declaration", () => {
		expect(() =>
			remote("n", {
				version: 1,
				params: {},
				hostAddress,
				// @ts-expect-error: `add` is a tick
				methods: { add: method() },
				// @ts-expect-error: `add` is a member
				ticks: { add: { gives: ["add"] } },
			}),
		).toThrow('n.ticks.add: "add" is a method member; a name is a member or a tick, never both');
		expect(() => untyped.remote("n", { version: 1, params: {}, hostAddress, ticks: { granted: {} } })).toThrow(
			'n.ticks.granted: "granted" is reserved',
		);
	});

	it("refuse ticks in a local contract", () => {
		expect(() => untyped.local("i", { version: 1, params: {}, members: {}, ticks: {} })).toThrow(
			'i: unknown key "ticks"',
		);
	});
});

describe("D11: one kind per name", () => {
	it("refuses one name as state and a method", () => {
		expect(() =>
			remote("n", {
				version: 1,
				params: {},
				hostAddress,
				// @ts-expect-error: `x` is both state and a method
				state: { x: str() },
				// @ts-expect-error: `x` is both a method and state
				methods: { x: method() },
			}),
		).toThrow('n.methods.x: "x" is declared twice');
	});
});

describe("reserved member names", () => {
	it.each(["then", "release", "granted", "state", "retry"])("refuses %s in remote, local and evolve", (name) => {
		expect(() => remote("n", { version: 1, params: {}, hostAddress, state: { [name]: str() } })).toThrow(
			`n.state.${name}: "${name}" is reserved: a reference has it`,
		);
		expect(() => local("n", { version: 1, params: {}, members: { [name]: method() } })).toThrow(
			`n.members.${name}: "${name}" is reserved: a reference has it`,
		);
		const base = local("n", { version: 1, params: {}, members: {} });
		expect(() => evolve(base, (e) => e.addState(name, str()))).toThrow(
			`n v2.members.${name}: "${name}" is reserved: a reference has it`,
		);
	});
});

describe("keyed members (slice 6a §12)", () => {
	it("declare a keyed member in a local contract: its own kind and a node of its own in the fingerprint", () => {
		const Keyed = local("app.store", { version: 1, params: {}, members: { notes: keyed(Note), add: method() } });
		const State = local("app.store", { version: 1, params: {}, members: { notes: Note, add: method() } });
		const members = currentMembers(Keyed);
		expect([[...members.keyed.keys()], [...members.state.keys()]]).toEqual([["notes"], []]);
		expect(Keyed.fingerprint).not.toBe(State.fingerprint);
		// Evolving the contract carries its keyed members over unchanged (their versions are slice 7's).
		const next = evolve(Keyed, (e) => e.addMethod("clear", str(), str()));
		expect(currentMembers(next).keyed.has("notes")).toBe(true);
	});

	it("refuse a keyed member in a remote contract, at the type level and at declaration", () => {
		expect(() =>
			remote("app.notes", {
				version: 1,
				params: {},
				hostAddress,
				// @ts-expect-error keyed members are only in local contracts
				state: { notes: keyed(Note) },
			}),
		).toThrow("app.notes.state.notes: keyed members are only in local contracts");
	});
});

describe("queries members (slice 14 §3.1)", () => {
	const args = { ofBoard: obj({ board: str() }), one: obj({ id: int() }) };
	const Store = local("app.store", { version: 1, params: {}, members: { notes: queries(Note, args), add: method() } });

	it("declare named queries in a local contract: their own kind, each query's argument schema in the fingerprint", () => {
		const members = currentMembers(Store);
		expect([...members.queries.get("notes")!.args.keys()]).toEqual(["ofBoard", "one"]);
		expect([...members.state.keys()]).toEqual([]);
		const other = { ...args, one: obj({ id: str() }) };
		const Changed = local("app.store", {
			version: 1,
			params: {},
			members: { notes: queries(Note, other), add: method() },
		});
		expect(Changed.fingerprint).not.toBe(Store.fingerprint);
		// A contract without one keeps its fingerprint: the pinned value in fingerprint.test.ts did not move.
		// Evolving the contract carries its queries members over unchanged (their edits are a later slice's).
		const next = evolve(Store, (e) => e.addMethod("clear", str(), str()));
		expect(currentMembers(next).queries.has("notes")).toBe(true);
		expect(() => evolve(Store, (e) => e.addState("notes", str()))).toThrow("already declared");
	});

	it("type the implementation as one named query per listed name", () => {
		type Notes = Implementation<typeof Store>["notes"];
		expectTypeOf<Notes["one"]>().toEqualTypeOf<NamedQuery<{ text: string }, { id: number }>>();
		expectTypeOf<Notes["ofBoard"]>().toEqualTypeOf<NamedQuery<{ text: string }, { board: string }>>();
	});

	it("refuse a queries member in a remote contract and argument schemas that are not closed", () => {
		expect(() =>
			untyped.remote("app.notes", {
				version: 1,
				params: {},
				hostAddress,
				state: { notes: queries(Note, {}) },
			}),
		).toThrow("app.notes.state.notes: queries members are only in local contracts");
		expect(() =>
			untyped.local("app.store", { version: 1, params: {}, members: { notes: queries(Note, { one: 5 as never }) } }),
		).toThrow("app.store.members.notes.args.one");
	});
});

describe("host-keyed keyed members", () => {
	const Session = hostKind("session", { id: str() });

	it("carry their host kind in the data and the fingerprint; string-keyed ones carry none", () => {
		const byAddress = local("store", {
			version: 1,
			params: {},
			members: { meta: keyed(obj({ n: int() }), Session) },
		});
		const byString = local("store", { version: 1, params: {}, members: { meta: keyed(obj({ n: int() })) } });
		const member = (contract: typeof byAddress | typeof byString) => currentMembers(contract).keyed.get("meta")!;
		expect(member(byAddress).key).toBe(Session);
		expect(member(byString).key).toBeUndefined();
		expect(byAddress.fingerprint).not.toBe(byString.fingerprint);
	});

	it("refuse a kind that was not declared", () => {
		expect(() =>
			local("store", { version: 1, params: {}, members: { meta: keyed(obj({}), { kind: "x" } as never) } }),
		).toThrow("x: not a declared host kind");
	});
});

describe('event members (decision "Events: fire-and-forget members")', () => {
	const Paddle = obj({ peer: str(), y: int() });

	it("declare events in a remote contract and with the local marker: their own kind, typed as event members", () => {
		const Match = remote("app.match", {
			version: 1,
			params: {},
			hostAddress,
			state: { score: int() },
			events: { paddle: Paddle },
		});
		const Store = local("app.store", { version: 1, params: {}, members: { score: int(), paddle: event(Paddle) } });
		expect([...currentMembers(Match).events.keys()]).toEqual(["paddle"]);
		const members = currentMembers(Store);
		expect([[...members.events.keys()], [...members.state.keys()]]).toEqual([["paddle"], ["score"]]);
		expectTypeOf<Implementation<typeof Store>["paddle"]>().toEqualTypeOf<EventMember<{ peer: string; y: number }>>();
	});

	it("keep one kind per name across the history", () => {
		expect(() =>
			untyped.remote("app.match", {
				version: 1,
				params: {},
				hostAddress,
				state: { paddle: Paddle },
				events: { paddle: Paddle },
			}),
		).toThrow('app.match.events.paddle: "paddle" is declared twice');
		const Store = local("app.store", { version: 1, params: {}, members: { paddle: event(Paddle) } });
		const without = evolve(Store, (e) => e.removeEvent("paddle"));
		expect(() => evolve(without, (e) => e.addState("paddle", Paddle))).toThrow(
			'"paddle" is an event member; its kind never changes',
		);
	});

	it("refuse bytes in events", () => {
		expect(() =>
			local("app.store", { version: 1, params: {}, members: { frame: event(obj({ data: bytes() })) } }),
		).toThrow("app.store.members.frame: an event's values are JSON only (no bytes())");
		expect(() =>
			untyped.remote("app.match", {
				version: 1,
				params: {},
				hostAddress,
				events: { x: method() },
			}),
		).toThrow("app.match.events.x: expected the schema of the event's values");
	});
});

describe("followed members (ERNDL-1242: listOf, whileFollowed)", () => {
	it("mark state members followed in both kinds, typed as their schema's watchables; the version lists them", () => {
		const Board = remote("app.board", {
			version: 1,
			params: {},
			hostAddress,
			state: { list: listOf(Note), detail: whileFollowed(str()), title: str(), mine: listOf(Note) },
			ticks: { owner: { gives: ["mine"] } },
		});
		const Store = local("app.store", { version: 1, params: {}, members: { list: listOf(Note), count: int() } });
		expect([...currentVersion(Board).followed].sort()).toEqual(["detail", "list", "mine"]);
		expect([...currentVersion(Board).grantable]).toEqual(["mine"]);
		expect([...currentVersion(Store).followed]).toEqual(["list"]);
		expect([...currentMembers(Store).state.keys()]).toEqual(["list", "count"]);
		expectTypeOf<Implementation<typeof Board>["list"]>().toEqualTypeOf<Watchable<ListOf<{ text: string }>>>();
		expectTypeOf<Implementation<typeof Board>["detail"]>().toEqualTypeOf<Watchable<string>>();
		// A grantable member is a builder, called only for a caller granted it (1242-requirements).
		expectTypeOf<Implementation<typeof Board>["mine"]>().toEqualTypeOf<() => Watchable<ListOf<{ text: string }>>>();
		expectTypeOf<Implementation<typeof Store>["list"]>().toEqualTypeOf<Watchable<ListOf<{ text: string }>>>();
	});

	// ERNDL-1476: the names a hold's `follow` and `followMembers` take where the contract is known.
	it("type FollowedName: a remote or local contract's listOf and whileFollowed members, none for a plain one", () => {
		const Board = remote("app.board", {
			version: 1,
			params: {},
			hostAddress,
			state: { list: listOf(Note), detail: whileFollowed(str()), title: str() },
		});
		const Store = local("app.store", { version: 1, params: {}, members: { list: listOf(Note), count: int() } });
		const Plain = remote("app.plain", { version: 1, params: {}, hostAddress, state: { title: str() } });
		expectTypeOf<FollowedName<typeof Board>>().toEqualTypeOf<"list" | "detail">();
		expectTypeOf<FollowedName<typeof Store>>().toEqualTypeOf<"list">();
		expectTypeOf<FollowedName<typeof Plain>>().toEqualTypeOf<never>();
	});

	it("give a list member the shape { rows, moreAfter }", () => {
		const Board = remote("app.board", { version: 1, params: {}, hostAddress, state: { list: listOf(Note) } });
		const Plain = remote("app.board", {
			version: 1,
			params: {},
			hostAddress,
			state: { list: obj({ rows: arr(Note), moreAfter: bool() }) },
		});
		expect(currentMembers(Board).state.get("list")!.normal).toEqual(currentMembers(Plain).state.get("list")!.normal);
	});

	it("refuse the marks anywhere but on a state member", () => {
		const followed = "listOf and whileFollowed mark a state member, not a schema elsewhere";
		expect(() =>
			untyped.remote("app.board", { version: 1, params: {}, hostAddress, events: { e: listOf(Note) } }),
		).toThrow(`app.board.events.e: ${followed}`);
		// A method's schemas, a schema inside a state member and a keyed member's are checked at their first read.
		expect(
			() =>
				untyped.remote("app.board", {
					version: 1,
					params: {},
					hostAddress,
					methods: { m: method(whileFollowed(Note) as never) },
				}).fingerprint,
		).toThrow(`app.board.methods.m.args: ${followed}`);
		expect(
			() =>
				untyped.remote("app.board", {
					version: 1,
					params: {},
					hostAddress,
					state: { nested: obj({ list: listOf(Note) as never }) },
				}).fingerprint,
		).toThrow(`app.board.state.nested.properties.list: ${followed}`);
		expect(
			() =>
				untyped.local("app.store", { version: 1, params: {}, members: { k: keyed(whileFollowed(Note) as never) } })
					.fingerprint,
		).toThrow(`app.store.members.k: ${followed}`);
	});
});
