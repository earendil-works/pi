// Device policy's judgements over an installed snapshot (`policy.ts`, target §4 "Policy"): what a thing runs against
// `allow` and `deny` (the URL and command matchers, the candidate URL read once), a row (a changing row before every
// early allow, a lock's gate and lock, a seeded kind never restricted, an unreadable layer through an interface), a
// make, an owner's write, a connection's attempt, a locked field's write (`lockRefusal`, `checkLocks`), the things a
// locked switch keeps (`protects`), the snapshot handle (`policyNow`), the texts a block and a refusal carry, the
// context of an owner's write (`storeWork`), slices by identity, and the wire row's shape.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT, createContextKey, withAbortSignal, withContextValue } from "@earendil-works/chord/context";
import { isChordError, type KindName, type Static, type ThingId } from "@earendil-works/pi-roam/v1";
import type { Block } from "../../src/things/block.ts";
import {
	bindsServer,
	blockMessage,
	checkLocks,
	type JudgedRow,
	type JudgedRowSchema,
	type LockGate,
	lockRefusal,
	makeBlock,
	type PolicyNow,
	policyNow,
	policyRefusal,
	policySlice,
	protects,
	rowBlock,
	runBlock,
	sameSlice,
	storeWork,
	writeBlock,
} from "../../src/things/policy.ts";
import { compilePolicy, type ThingRuns } from "../../src/things/policy-compile.ts";
import { CHANGING, SET } from "../../src/things/tables.ts";
import {
	AT,
	admin,
	DEVICE,
	FOREIGN,
	HOME,
	KEEPER,
	lockOf,
	NOTE,
	now,
	organization,
	PROVIDER,
	row,
	SERVER,
	UNREADABLE,
	url,
} from "./policies.ts";

const reason = (block: Block | undefined) => block?.reason;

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

	it("reads the candidate URL once per judgement, whatever the number of matchers", (t) => {
		const n = now([
			admin({
				"pi.test.server": {
					deny: [
						{ kind: "url", url: "https://a.example/" },
						{ kind: "url", url: "https://b.example/" },
					],
					allow: [{ kind: "url", url: "https://c.example/" }],
				},
			}),
		]);
		const parse = t.mock.method(URL, "parse");
		assert.equal(judge(n, url("https://c.example/x")), undefined);
		assert.equal(parse.mock.callCount(), 1, "the candidate URL is parsed once per judgement");
	});
});

describe("rowBlock", () => {
	it("closes a changing row before every early allow: no entry, no registration", () => {
		const open = now([]);
		assert.deepEqual(
			rowBlock(open, SERVER, row("t", url("https://a/"), { runsState: CHANGING })),
			{ reason: "checking" },
			"a changing row is closed",
		);
		assert.equal(reason(rowBlock(open, undefined, row("t", undefined, { runsState: CHANGING }))), "checking");
		assert.equal(rowBlock(open, SERVER, row("t", undefined)), undefined);
	});

	it("holds back a kind with no registration only while anything restricts", () => {
		assert.equal(rowBlock(now([]), undefined, row("t", undefined)), undefined);
		const restricted = now([admin({ "pi.test.server": { make: "none" } })]);
		assert.equal(
			reason(rowBlock(restricted, undefined, row("t", undefined))),
			"unregistered",
			"a kind with no registration is held back while anything restricts",
		);
	});

	it("closes an unjudged row of a restricted runs kind, not of an unrestricted one", () => {
		const restricted = now([admin({ "pi.test.server": { allow: [{ kind: "url", url: "https://a/" }] } })]);
		assert.deepEqual(rowBlock(restricted, SERVER, row("t", undefined)), { reason: "checking", by: "admin" });
		assert.equal(rowBlock(now([]), SERVER, row("t", undefined)), undefined);
	});

	it("blocks every thing of a kind no layer lets make", () => {
		assert.deepEqual(
			rowBlock(now([admin({ "pi.test.connection": { make: "none" } })]), PROVIDER, row("p", undefined)),
			{ reason: "noMake", by: "admin" },
		);
	});

	it("blocks a thing bound only through its interface while a layer can't be read, a note's not", () => {
		const unreadable = now([UNREADABLE]);
		assert.equal(
			reason(rowBlock(unreadable, FOREIGN, row("p", undefined))),
			"invalid",
			"the interface's kinds blocked",
		);
		assert.equal(rowBlock(unreadable, NOTE, row("n", undefined)), undefined);
	});

	it("never holds back a seeded kind's thing, whatever its interface's entry says", () => {
		const n = now([admin({ "pi.environments.machine": { make: "none" } })]);
		assert.equal(rowBlock(n, DEVICE, row("device", undefined)), undefined, "This device stays usable");
		assert.equal(rowBlock(now([UNREADABLE]), DEVICE, row("device", undefined)), undefined);
	});

	it("admits a listed thing only as its declaration says, by its keeper and file, with the same value", () => {
		const declared = new Map([["t" as ThingId, { layer: "admin" as const, ...KEEPER, runs: url("https://a/") }]]);
		const n = now([admin({ "pi.test.server": { make: "listed" } })], { declared });
		const kept = { keptBy: KEEPER.keeper, keptFile: KEEPER.file };
		assert.equal(rowBlock(n, SERVER, row("t", url("https://a/"), kept)), undefined);
		assert.equal(reason(rowBlock(n, SERVER, row("t", url("https://b/"), kept))), "notListed");
		assert.equal(
			reason(rowBlock(n, SERVER, row("t", url("https://a/")))),
			"notListed",
			"a listed thing needs its declaration's keeper and file",
		);
		const weaker = new Map([["t" as ThingId, { ...declared.get("t" as ThingId)!, layer: "pi" as const }]]);
		assert.equal(
			reason(rowBlock({ ...n, declared: weaker }, SERVER, row("t", url("https://a/"), kept))),
			"notListed",
		);
	});

	it("holds back a gated kind's seed (applying or unapplied) and every other thing of it; in force, only the others", () => {
		const entry = lockOf("seed");
		const applying: LockGate = { ...entry, kind: "applying", since: 0 };
		const kinds = (gate: LockGate) => new Map<KindName, LockGate>([[NOTE.kind, gate]]);
		const gated = now([], { gates: kinds(applying) });
		assert.equal(reason(rowBlock(gated, NOTE, row("seed", undefined))), "applying");
		assert.equal(reason(rowBlock(gated, NOTE, row("other", undefined))), "locked");
		const held = now([], {
			gates: kinds({ ...entry, kind: "heldClosed", why: { namespace: "test", key: "pushFailed", params: [] } }),
		});
		assert.equal(reason(rowBlock(held, NOTE, row("seed", undefined))), "unapplied");
		const noSeed = now([], { gates: kinds({ ...applying, seed: "" }) });
		assert.equal(reason(rowBlock(noSeed, NOTE, row("other", undefined))), "applying");
		const locked = now([], { locked: new Map([[NOTE.kind, entry]]) });
		assert.equal(rowBlock(locked, NOTE, row("seed", undefined)), undefined);
		assert.equal(
			reason(rowBlock(locked, NOTE, row("other", undefined))),
			"locked",
			"another thing of a locked kind is not applied",
		);
	});

	it("binds server code with every restriction, never with a lock's blocks", () => {
		for (const r of ["noMake", "notListed", "notAllowed", "checking", "invalid", "gone", "unregistered"] as const)
			assert.equal(bindsServer({ reason: r }), true, r);
		for (const r of ["applying", "unapplied", "locked"] as const) assert.equal(bindsServer({ reason: r }), false, r);
	});
});

describe("makeBlock", () => {
	const kept = { ...KEEPER, layer: "admin" as const, generation: 3 };
	const make = (n: PolicyNow, runs: ThingRuns | undefined, facts = SERVER) =>
		reason(makeBlock(n, facts, "t" as ThingId, runs, null, "wire"));

	it("refuses what the layers refuse and admits a listed make only with a matching claim and declaration", () => {
		const declared = new Map([["t" as ThingId, { layer: "admin" as const, ...KEEPER, runs: url("https://a/") }]]);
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

	it("refuses a kind blocked whole, one no layer lets make, and what a deny names", () => {
		const bad = now([admin({ "pi.test.server": { allow: [{ kind: "url", url: "nope" }] } })]);
		assert.equal(make(bad, url("https://a/")), "invalid", "a make of a kind blocked whole is refused");
		assert.equal(make(now([admin({ "pi.test.server": { make: "none" } })]), url("https://a/")), "noMake");
		const denying = now([admin({ "pi.test.server": { deny: [{ kind: "url", url: "https://evil.example/" }] } })]);
		assert.equal(make(denying, url("https://evil.example/x")), "notAllowed", "a make running what a deny names");
		assert.equal(make(denying, url("https://good.example/")), undefined);
	});

	it("refuses a make bound only through an interface while a layer can't be read, a note's not", () => {
		const unreadable = now([UNREADABLE]);
		assert.equal(make(unreadable, undefined, FOREIGN), "invalid");
		assert.equal(make(unreadable, undefined, NOTE), undefined);
	});

	it("never refuses a seeded kind's make, whatever its interface's entry says", () => {
		const n = now([admin({ "pi.environments.machine": { make: "none" } })]);
		assert.equal(reason(makeBlock(n, DEVICE, "device" as ThingId, undefined, null, "server")), undefined);
	});

	it("refuses a caller's make of a locked kind, not server code's", () => {
		const n = now([], { gates: new Map([[NOTE.kind, { ...lockOf(""), kind: "applying", since: 0 } as LockGate]]) });
		assert.equal(
			reason(makeBlock(n, NOTE, "s" as ThingId, undefined, null, "wire")),
			"locked",
			"a caller's make of a locked kind is refused",
		);
		assert.equal(makeBlock(n, NOTE, "s" as ThingId, undefined, null, "server"), undefined);
	});
});

describe("writeBlock", () => {
	it("lets only the row's keeper and file write a listed thing's declared value", () => {
		const declared = new Map([["t" as ThingId, { layer: "admin" as const, ...KEEPER, runs: url("https://b/") }]]);
		const n = now([admin({ "pi.test.server": { make: "listed" } })], { declared });
		const current = row("t", url("https://a/"), { keptBy: KEEPER.keeper, keptFile: KEEPER.file });
		const keeper = { kind: "keeper" as const, ...KEEPER, generation: 1 };
		assert.equal(writeBlock(n, SERVER, current, url("https://b/"), keeper), undefined);
		assert.equal(reason(writeBlock(n, SERVER, current, url("https://c/"), keeper)), "notListed");
		assert.equal(reason(writeBlock(n, SERVER, current, url("https://b/"), { kind: "caller" })), "notListed");
		assert.equal(
			reason(writeBlock(n, SERVER, current, url("https://b/"), { ...keeper, file: "x.json" })),
			"notListed",
			"a write by the keeper of another file is refused",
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
		assert.equal(
			reason(runBlock({ block: null, runs: url("https://b/") }, url("https://a/"))),
			"checking",
			"an attempt captured before a change is stale",
		);
		assert.equal(reason(runBlock({ block: null, runs: null }, url("https://a/"))), "checking");
		assert.equal(reason(runBlock({ block: { reason: "gone" }, runs: null }, url("https://a/"))), "gone");
	});
});

describe("locked fields", () => {
	const seed = "seed" as ThingId;
	const states = (fields: Parameters<typeof lockOf>[1]) => [
		now([], { gates: new Map([[NOTE.kind, { ...lockOf(seed, fields), kind: "applying", since: 0 } as LockGate]]) }),
		now([], { locked: new Map([[NOTE.kind, lockOf(seed, fields)]]) }),
	];

	it("refuses a change of a frozen field, requested or in force, and admits an unchanged write", () => {
		for (const n of states(new Map([["disabled", { kind: "frozen" }]]))) {
			const refused = lockRefusal(n, NOTE.kind, seed, "disabled", ["bash"], []);
			assert.ok(isChordError(refused, "forbidden"), "a frozen field's change is refused");
			assert.equal(lockRefusal(n, NOTE.kind, seed, "disabled", ["bash"], ["bash"]), undefined);
			assert.equal(lockRefusal(n, NOTE.kind, seed, "other", 1, 2), undefined);
			assert.equal(lockRefusal(n, NOTE.kind, "x" as ThingId, "disabled", ["bash"], []), undefined);
		}
	});

	it("admits writing the bound value once it is bound", () => {
		for (const n of states(new Map([["disabled", { kind: "value", value: [] }]]))) {
			assert.equal(lockRefusal(n, NOTE.kind, seed, "disabled", ["bash"], []), undefined);
			assert.ok(lockRefusal(n, NOTE.kind, seed, "disabled", [], ["git"]) !== undefined);
		}
	});

	it("binds nothing while the lock's seed isn't made", () => {
		const n = now([], { locked: new Map([[NOTE.kind, lockOf("", new Map([["on", { kind: "frozen" }]]))]]) });
		assert.equal(lockRefusal(n, NOTE.kind, seed, "on", true, false), undefined);
	});

	it("throws the first refused change through the handle, refuses a cancelled call's write and while no policy is installed", () => {
		const [n] = states(new Map([["on", { kind: "frozen" }]]));
		const handle = { value: n as PolicyNow | undefined };
		const changes = [
			{ field: "name", from: "a", to: "b" },
			{ field: "on", from: true, to: false },
		];
		assert.throws(
			() => checkLocks(handle, NOTE.kind, seed, changes, BACKGROUND_CONTEXT),
			(error) => isChordError(error, "forbidden"),
			"a write changing a locked field is refused in its check",
		);
		checkLocks(handle, NOTE.kind, seed, [{ field: "on", from: true, to: true }], BACKGROUND_CONTEXT);
		// A write whose call was cancelled by its commit: refused with its cancellation, whatever the lock says.
		const cancelled = new AbortController();
		cancelled.abort(new Error("test: the caller went"));
		assert.throws(
			() =>
				checkLocks(
					handle,
					NOTE.kind,
					seed,
					[{ field: "on", from: true, to: true }],
					withAbortSignal(cancelled.signal, BACKGROUND_CONTEXT),
				),
			/the caller went/,
			"a cancelled call's write refused at its commit",
		);
		handle.value = undefined;
		assert.throws(
			() => checkLocks(handle, NOTE.kind, seed, [], BACKGROUND_CONTEXT),
			(error) => isChordError(error, "unavailable"),
			"no installed policy refuses",
		);
		assert.throws(
			() => policyNow(handle),
			(error) => isChordError(error, "unavailable"),
		);
	});
});

describe("protects", () => {
	const thing = "kept" as ThingId;
	const keeps = new Map([[thing, { kind: NOTE.kind, field: "tools" }]]);
	const switchOn = (field: { readonly kind: "value"; readonly value: boolean } | { readonly kind: "frozen" }) =>
		new Map([["tools", field]]);

	it("protects a kept thing while its switch is locked on, requested (frozen or bound) or in force", () => {
		const gate = (field: Parameters<typeof switchOn>[0]): LockGate => ({
			...lockOf("seed", switchOn(field)),
			kind: "applying",
			since: 0,
		});
		const requested = (field: Parameters<typeof switchOn>[0]) =>
			now([], { keeps, gates: new Map([[NOTE.kind, gate(field)]]) });
		assert.ok(protects(requested({ kind: "frozen" }), thing), "a requested lock protects while its field is frozen");
		assert.ok(protects(requested({ kind: "value", value: true }), thing));
		const inForce = now([], {
			keeps,
			locked: new Map([[NOTE.kind, lockOf("seed", switchOn({ kind: "value", value: true }))]]),
		});
		assert.ok(protects(inForce, thing), "a lock in force on true protects");
	});

	it("protects nothing locked off, unlocked, or not kept", () => {
		const off = now([], {
			keeps,
			locked: new Map([[NOTE.kind, lockOf("seed", switchOn({ kind: "value", value: false }))]]),
		});
		assert.equal(protects(off, thing), undefined);
		assert.equal(protects(now([], { keeps }), thing), undefined);
		assert.equal(protects(now([]), thing), undefined);
	});
});

describe("texts", () => {
	it("say a thing's block by its line and a make's refusal by who sets it", () => {
		assert.equal(blockMessage({ reason: "applying", by: "admin" }).key, "policyBeingApplied");
		assert.equal(blockMessage({ reason: "unapplied", by: "admin" }).key, "policyNotApplied");
		assert.equal(blockMessage({ reason: "locked", by: "admin" }).key, "policyNotAppliedHere");
		assert.deepEqual(blockMessage({ reason: "noMake", by: "organization" }).params, ["organization"]);
		const refused = policyRefusal(NOTE.kind, { reason: "locked", by: "admin" });
		assert.ok(isChordError(refused, "forbidden"));
		assert.deepEqual(
			(refused.details as { readonly message: { readonly key: string } }).message.key,
			"policyLocked",
			"a locked kind's make is refused as set by its layer",
		);
		const denied = policyRefusal(SERVER.kind, { reason: "notAllowed", by: "admin" });
		assert.equal((denied.details as { readonly message: { readonly key: string } }).message.key, "policyNotAllowed");
	});
});

describe("storeWork", () => {
	it("keeps the call's values and takes the object's lifetime signal instead of the caller's", () => {
		const key = createContextKey<string>("test.call");
		const caller = new AbortController();
		const object = new AbortController();
		const call = withContextValue(key, "the call", withAbortSignal(caller.signal, BACKGROUND_CONTEXT));
		const live = withAbortSignal(object.signal, BACKGROUND_CONTEXT);
		const work = storeWork(call, live);
		assert.equal(work.value(key), "the call");
		assert.equal(work.abortSignal, object.signal, "the work runs on the object's lifetime signal");
		caller.abort();
		assert.equal(work.abortSignal?.aborted, false, "the caller's cancellation doesn't end the work");
	});
});

describe("the wire row", () => {
	it("is a judged row as it is: `Things.judgedRow`'s answer needs no cast", () => {
		const wire: Static<typeof JudgedRowSchema> = {
			thing: "t" as ThingId,
			runsState: SET,
			runs: url("https://a/"),
			keptBy: "",
			keptFile: "",
		};
		const judged: JudgedRow = wire;
		assert.equal(rowBlock(now([]), SERVER, judged), undefined);
	});
});

describe("slices", () => {
	it("are the same while the kind's parts keep their identity", () => {
		const layers = [admin({ "pi.test.server": { make: "none" } })];
		const first = now(layers);
		const second = { ...first, compiled: compilePolicy(layers, { ...AT, generation: 2 }, first.compiled) };
		assert.ok(sameSlice(policySlice(first, SERVER), policySlice(second, SERVER)));
		assert.ok(sameSlice(undefined, undefined));
		assert.ok(!sameSlice(policySlice(first, SERVER), undefined));
	});
});
