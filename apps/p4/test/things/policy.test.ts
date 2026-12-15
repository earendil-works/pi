// The policy's pure part (`policy.ts`, target §4 "Policy"): the merge of the layers' restrictions per kind (a kind's
// own entry over its interface's within a layer, the strictest `make` across layers, every `allow` admitting and any
// `deny` refusing), the URL and command matchers, a kind blocked whole when its restriction can't be applied, entries
// reported where a kind can't be restricted, an unchanged kind's policy kept by identity across compiles, and the
// judgements: a row (a changing row before every early allow, a lock's gate and lock), a make, an owner's write, a
// connection's attempt and a locked field's write.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isChordError, type KindName, type PluginName, type ThingId } from "@earendil-works/p4/v1";
import type { RegisteredKind } from "../../src/things/contract.server.ts";
import {
	type Block,
	bindsServer,
	compilePolicy,
	type JudgedRow,
	type KindEntry,
	type KindFacts,
	type LayerInput,
	type LockEntry,
	type LockGate,
	lockRefusal,
	makeBlock,
	type PolicyNow,
	policySlice,
	rowBlock,
	runBlock,
	sameSlice,
	type ThingRuns,
	writeBlock,
} from "../../src/things/policy.ts";
import { CHANGING, SET, UNJUDGED } from "../../src/things/tables.ts";

const HOME = "/home/ana";
const AT = { generation: 1, home: HOME };

/** A runs kind implementing the providers-like interface `pi.test.connection`. */
const SERVER: KindFacts = {
	kind: "pi.test.server" as KindName,
	level: "thing",
	implements: "",
	restrict: "runs",
	seeded: false,
	values: undefined,
	withholds: undefined,
};
const PROVIDER: KindFacts = {
	kind: "pi.test.provider" as KindName,
	level: "thing",
	implements: "pi.test.connection" as KindName,
	restrict: "make",
	seeded: false,
	values: undefined,
	withholds: undefined,
};
/** A third party's kind of the same interface that declares no `restrict`. */
const FOREIGN: KindFacts = { ...PROVIDER, kind: "acme.provider" as KindName, restrict: "none" };
const NOTE: KindFacts = {
	kind: "pi.test.note" as KindName,
	level: "thing",
	implements: "",
	restrict: "none",
	seeded: false,
	values: undefined,
	withholds: undefined,
};
const SPACE: KindFacts = {
	kind: "pi.test.space" as KindName,
	level: "workspace",
	implements: "",
	restrict: "none",
	seeded: false,
	values: undefined,
	withholds: undefined,
};

const admin = (kinds: Record<string, KindEntry>): LayerInput => ({
	layer: "admin",
	label: "device policy",
	kinds,
	unreadable: undefined,
});
const organization = (kinds: Record<string, KindEntry>): LayerInput => ({
	layer: "organization",
	label: "organization",
	kinds,
	unreadable: undefined,
});

const url = (u: string): ThingRuns => ({ kind: "url", url: u });
const now = (layers: readonly LayerInput[], more: Partial<PolicyNow> = {}): PolicyNow => ({
	compiled: compilePolicy(layers, AT),
	gates: new Map(),
	locked: new Map(),
	declared: new Map(),
	keeps: new Map(),
	...more,
});
const row = (thing: string, runs: ThingRuns | undefined, more: Partial<JudgedRow> = {}): JudgedRow => ({
	thing: thing as ThingId,
	runsState: runs === undefined ? UNJUDGED : SET,
	runs,
	keptBy: "",
	keptFile: "",
	...more,
});
const reason = (block: Block | undefined) => block?.reason;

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

	it("blocks a kind whole: allow on a kind without runs, a matcher that won't parse, a layer that can't be read", () => {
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
		const unreadable = compilePolicy([{ ...admin({}), unreadable: "unreadable" }], AT);
		assert.equal(unreadable.of(SERVER)?.invalid?.by, "admin");
		assert.equal(unreadable.of(NOTE), undefined);
		assert.equal(unreadable.restricts, true);
	});

	it("keeps an unchanged kind's policy object across compiles, a changed one's new", () => {
		const first = compilePolicy(
			[
				admin({
					"pi.test.server": { allow: [{ kind: "url", url: "https://a/" }] },
					"pi.test.provider": { make: "none" },
				}),
			],
			AT,
		);
		const server = first.of(SERVER);
		const provider = first.of(PROVIDER);
		const second = compilePolicy(
			[
				admin({
					"pi.test.server": { allow: [{ kind: "url", url: "https://a/" }] },
					"pi.test.provider": { make: "listed" },
				}),
			],
			{ generation: 2, home: HOME },
			first,
		);
		assert.equal(second.of(SERVER), server);
		assert.notEqual(second.of(PROVIDER), provider);
		assert.equal(second.of(PROVIDER)?.make.rule, "listed");
	});
});

describe("matchers", () => {
	const allowing = (...urls: string[]) =>
		now([admin({ "pi.test.server": { allow: urls.map((u) => ({ kind: "url" as const, url: u })) } })]);
	const judge = (n: PolicyNow, runs: ThingRuns) => reason(rowBlock(n, SERVER, row("t", runs)));

	it("admits a URL of the same origin at or below the prefix's path, at a name's boundary", () => {
		const n = allowing("https://mcp.acme.internal/docs/");
		assert.equal(judge(n, url("https://mcp.acme.internal/docs")), undefined);
		assert.equal(judge(n, url("https://MCP.acme.internal:443/docs/%7ex?q=1")), undefined);
		assert.equal(judge(n, url("https://mcp.acme.internal/docsx")), "notAllowed");
		assert.equal(judge(n, url("https://mcp.acme.internal.evil.com/docs")), "notAllowed");
		assert.equal(judge(n, url("https://mcp.acme.internal@evil.example/docs")), "notAllowed");
		assert.equal(judge(n, url("http://mcp.acme.internal/docs")), "notAllowed");
		assert.equal(judge(n, { kind: "command", command: "npx", args: [], folder: null }), "notAllowed");
	});

	it("matches a command by its program, its arguments when given, and its folder at or below", () => {
		const n = now([
			admin({
				"pi.test.server": {
					allow: [{ kind: "command", command: "npx", folder: "/home/ana/code" }],
					deny: [{ kind: "command", command: "npx", args: ["evil"] }],
				},
			}),
		]);
		assert.equal(judge(n, { kind: "command", command: "npx", args: ["ok"], folder: "/home/ana/code/a" }), undefined);
		assert.equal(
			judge(n, { kind: "command", command: "npx", args: ["evil"], folder: "/home/ana/code" }),
			"notAllowed",
		);
		assert.equal(judge(n, { kind: "command", command: "npx", args: [], folder: null }), "notAllowed");
		const home = now([admin({ "pi.test.server": { allow: [{ kind: "command", command: "npx", folder: HOME }] } })]);
		assert.equal(judge(home, { kind: "command", command: "npx", args: [], folder: null }), undefined);
	});

	it("needs every layer's allow and refuses on any layer's deny", () => {
		const n = now([
			admin({
				"pi.test.server": {
					allow: [
						{ kind: "url", url: "https://a.dev/" },
						{ kind: "url", url: "https://b.dev/" },
					],
				},
			}),
			organization({ "pi.test.server": { allow: [{ kind: "url", url: "https://a.dev/" }] } }),
		]);
		assert.equal(judge(n, url("https://a.dev/x")), undefined);
		assert.deepEqual(rowBlock(n, SERVER, row("t", url("https://b.dev/x"))), {
			reason: "notAllowed",
			by: "organization",
		});
	});
});

describe("rowBlock", () => {
	it("closes a changing row before every early allow: no entry, no registration", () => {
		const open = now([]);
		assert.deepEqual(rowBlock(open, SERVER, row("t", url("https://a/"), { runsState: CHANGING })), {
			reason: "checking",
		});
		assert.equal(reason(rowBlock(open, undefined, row("t", undefined, { runsState: CHANGING }))), "checking");
		assert.equal(rowBlock(open, SERVER, row("t", undefined)), undefined);
	});

	it("holds back a kind with no registration only while anything restricts", () => {
		assert.equal(rowBlock(now([]), undefined, row("t", undefined)), undefined);
		const restricted = now([admin({ "pi.test.server": { make: "none" } })]);
		assert.equal(reason(rowBlock(restricted, undefined, row("t", undefined))), "unregistered");
	});

	it("closes an unjudged row of a restricted runs kind, not of an unrestricted one", () => {
		const restricted = now([admin({ "pi.test.server": { allow: [{ kind: "url", url: "https://a/" }] } })]);
		assert.deepEqual(rowBlock(restricted, SERVER, row("t", undefined)), { reason: "checking", by: "admin" });
		assert.equal(rowBlock(now([]), SERVER, row("t", undefined)), undefined);
	});

	it("blocks every thing of a kind no layer lets make", () => {
		assert.deepEqual(
			rowBlock(now([admin({ "pi.test.connection": { make: "none" } })]), PROVIDER, row("p", undefined)),
			{
				reason: "noMake",
				by: "admin",
			},
		);
	});

	it("admits a listed thing only as its declaration says, by its keeper and file, with the same value", () => {
		const declared = new Map([
			[
				"t" as ThingId,
				{ layer: "admin" as const, keeper: "pi.mcp" as PluginName, file: "mcp.json", runs: url("https://a/") },
			],
		]);
		const n = now([admin({ "pi.test.server": { make: "listed" } })], { declared });
		const kept = { keptBy: "pi.mcp" as PluginName, keptFile: "mcp.json" };
		assert.equal(rowBlock(n, SERVER, row("t", url("https://a/"), kept)), undefined);
		assert.equal(reason(rowBlock(n, SERVER, row("t", url("https://b/"), kept))), "notListed");
		assert.equal(reason(rowBlock(n, SERVER, row("t", url("https://a/")))), "notListed");
		const weaker = new Map([["t" as ThingId, { ...declared.get("t" as ThingId)!, layer: "pi" as const }]]);
		assert.equal(
			reason(rowBlock({ ...n, declared: weaker }, SERVER, row("t", url("https://a/"), kept))),
			"notListed",
		);
	});

	it("holds back a gated kind's seed (applying or unapplied) and every other thing of it; in force, only the others", () => {
		const entry: LockEntry = {
			by: "admin",
			seed: "seed" as ThingId,
			registration: {} as RegisteredKind,
			fields: new Map(),
		};
		const applying: LockGate = { ...entry, kind: "applying" };
		const kinds = (gate: LockGate) => new Map<KindName, LockGate>([[NOTE.kind, gate]]);
		const gated = now([], { gates: kinds(applying) });
		assert.equal(reason(rowBlock(gated, NOTE, row("seed", undefined))), "applying");
		assert.equal(reason(rowBlock(gated, NOTE, row("other", undefined))), "locked");
		const held = now([], { gates: kinds({ ...entry, kind: "heldClosed", why: "push failed" }) });
		assert.equal(reason(rowBlock(held, NOTE, row("seed", undefined))), "unapplied");
		const noSeed = now([], { gates: kinds({ ...applying, seed: "" }) });
		assert.equal(reason(rowBlock(noSeed, NOTE, row("other", undefined))), "applying");
		const locked = now([], { locked: new Map([[NOTE.kind, entry]]) });
		assert.equal(rowBlock(locked, NOTE, row("seed", undefined)), undefined);
		assert.equal(reason(rowBlock(locked, NOTE, row("other", undefined))), "locked");
	});

	it("binds server code with every restriction, never with a lock's blocks", () => {
		for (const r of ["noMake", "notListed", "notAllowed", "checking", "invalid", "gone", "unregistered"] as const)
			assert.equal(bindsServer({ reason: r }), true, r);
		for (const r of ["applying", "unapplied", "locked"] as const) assert.equal(bindsServer({ reason: r }), false, r);
	});
});

describe("makeBlock", () => {
	const kept = { keeper: "pi.mcp" as PluginName, layer: "admin" as const, file: "mcp.json", generation: 3 };
	it("refuses what the layers refuse and admits a listed make only with a matching claim and declaration", () => {
		const declared = new Map([
			["t" as ThingId, { layer: "admin" as const, keeper: kept.keeper, file: kept.file, runs: url("https://a/") }],
		]);
		const n = now([admin({ "pi.test.server": { make: "listed", deny: [{ kind: "url", url: "https://a/x" }] } })], {
			declared,
		});
		const block = (runs: ThingRuns, claim: typeof kept | null) =>
			reason(makeBlock(n, SERVER, "t" as ThingId, runs, claim, "server"));
		assert.equal(block(url("https://a/"), kept), undefined);
		assert.equal(block(url("https://a/"), null), "notListed");
		assert.equal(block(url("https://b/"), kept), "notListed");
		assert.equal(block(url("https://a/"), { ...kept, file: "other.json" }), "notListed");
		assert.equal(reason(makeBlock(n, SERVER, "u" as ThingId, url("https://a/"), kept, "server")), "notListed");
	});

	it("refuses a caller's make of a locked kind, not server code's", () => {
		const entry: LockEntry = { by: "admin", seed: "", registration: {} as RegisteredKind, fields: new Map() };
		const n = now([], { gates: new Map([[NOTE.kind, { ...entry, kind: "applying" } as LockGate]]) });
		assert.equal(reason(makeBlock(n, NOTE, "s" as ThingId, undefined, null, "wire")), "locked");
		assert.equal(makeBlock(n, NOTE, "s" as ThingId, undefined, null, "server"), undefined);
	});
});

describe("writeBlock", () => {
	it("lets only the row's keeper and file write a listed thing's declared value", () => {
		const declared = new Map([
			[
				"t" as ThingId,
				{ layer: "admin" as const, keeper: "pi.mcp" as PluginName, file: "mcp.json", runs: url("https://b/") },
			],
		]);
		const n = now([admin({ "pi.test.server": { make: "listed" } })], { declared });
		const current = row("t", url("https://a/"), { keptBy: "pi.mcp" as PluginName, keptFile: "mcp.json" });
		const keeper = { kind: "keeper" as const, keeper: "pi.mcp" as PluginName, file: "mcp.json", generation: 1 };
		assert.equal(writeBlock(n, SERVER, current, url("https://b/"), keeper), undefined);
		assert.equal(reason(writeBlock(n, SERVER, current, url("https://c/"), keeper)), "notListed");
		assert.equal(reason(writeBlock(n, SERVER, current, url("https://b/"), { kind: "caller" })), "notListed");
		assert.equal(
			reason(writeBlock(n, SERVER, current, url("https://b/"), { ...keeper, file: "x.json" })),
			"notListed",
		);
	});

	it("refuses a value the allow list doesn't admit", () => {
		const n = now([admin({ "pi.test.server": { allow: [{ kind: "url", url: "https://a/" }] } })]);
		assert.equal(
			reason(writeBlock(n, SERVER, row("t", url("https://a/")), url("https://b/"), { kind: "caller" })),
			"notAllowed",
		);
	});
});

describe("runBlock", () => {
	it("refuses an attempt whose captured value isn't the committed one", () => {
		assert.equal(runBlock({ block: null, runs: url("https://a/") }, url("https://a/")), undefined);
		assert.equal(reason(runBlock({ block: null, runs: url("https://b/") }, url("https://a/"))), "checking");
		assert.equal(reason(runBlock({ block: null, runs: null }, url("https://a/"))), "checking");
		assert.equal(reason(runBlock({ block: { reason: "gone" }, runs: null }, url("https://a/"))), "gone");
	});
});

describe("lockRefusal", () => {
	const seed = "seed" as ThingId;
	const entry = (fields: LockEntry["fields"]): LockEntry => ({
		by: "admin",
		seed,
		registration: {} as RegisteredKind,
		fields,
	});
	const states = (e: LockEntry) => [
		now([], { gates: new Map([[NOTE.kind, { ...e, kind: "applying" } as LockGate]]) }),
		now([], { locked: new Map([[NOTE.kind, e]]) }),
	];

	it("refuses a change of a frozen field, requested or in force, and admits an unchanged write", () => {
		for (const n of states(entry(new Map([["disabled", { kind: "frozen" }]])))) {
			const refused = lockRefusal(n, NOTE.kind, seed, "disabled", ["bash"], []);
			assert.ok(isChordError(refused, "forbidden"));
			assert.equal(lockRefusal(n, NOTE.kind, seed, "disabled", ["bash"], ["bash"]), undefined);
			assert.equal(lockRefusal(n, NOTE.kind, seed, "other", 1, 2), undefined);
			assert.equal(lockRefusal(n, NOTE.kind, "x" as ThingId, "disabled", ["bash"], []), undefined);
		}
	});

	it("admits writing the bound value once it is bound", () => {
		for (const n of states(entry(new Map([["disabled", { kind: "value", value: [] }]])))) {
			assert.equal(lockRefusal(n, NOTE.kind, seed, "disabled", ["bash"], []), undefined);
			assert.ok(lockRefusal(n, NOTE.kind, seed, "disabled", [], ["git"]) !== undefined);
		}
	});
});

describe("slices", () => {
	it("are the same while the kind's parts keep their identity", () => {
		const layers = [admin({ "pi.test.server": { make: "none" } })];
		const first = now(layers);
		const second = { ...first, compiled: compilePolicy(layers, { generation: 2, home: HOME }, first.compiled) };
		assert.ok(sameSlice(policySlice(first, SERVER), policySlice(second, SERVER)));
		assert.ok(sameSlice(undefined, undefined));
		assert.ok(!sameSlice(policySlice(first, SERVER), undefined));
	});
});
