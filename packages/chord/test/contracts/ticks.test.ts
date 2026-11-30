import { describe, expect, it } from "vitest";
import type { Contract } from "../../src/contracts/index.ts";
import { evolve, hostKind, method, remote, str, tickMapping, ticksOf } from "../../src/contracts/index.ts";
import { contractData, type MembersData } from "../../src/contracts/internal.ts";
import { type DeclaredTick, versionTicks } from "../../src/contracts/ticks.ts";
import { countVersionReads, tickLabel } from "../support.ts";

const Server = hostKind("server");

/** Members of the given method names, for `versionTicks`. */
function methods(...names: string[]): MembersData {
	const declared = remote("ticks.members", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		methods: Object.fromEntries(names.map((name) => [name, method()])),
	});
	return contractData(declared).versions[0]!.members;
}

/** Declared ticks from `{ name: gives }`. */
function declared(ticks: Record<string, string[]>): Map<string, DeclaredTick> {
	return new Map(Object.entries(ticks).map(([tick, gives]) => [tick, { label: undefined, gives: [...gives].sort() }]));
}

describe("a version's ticks (versionTicks)", () => {
	it("are sorted by name, each with its closure and the members the closure gives; the given members", () => {
		const { ticks, grantable } = versionTicks(
			declared({ moderate: ["clear", "draw", "export"], draw: ["add"], export: [], idle: [] }),
			methods("add", "clear", "point"),
			"t.ticks",
		);
		expect(ticks.map(({ name, closure, members }) => [name, closure, members])).toEqual([
			["draw", ["draw"], ["add"]],
			["export", ["export"], []],
			["idle", ["idle"], []],
			["moderate", ["draw", "export", "moderate"], ["add", "clear"]],
		]);
		expect([...grantable].sort()).toEqual(["add", "clear"]);
	});

	it("share a closure reached twice (a diamond) and refuse a cycle, naming it", () => {
		const diamond = versionTicks(
			declared({ top: ["left", "right"], left: ["base"], right: ["base"], base: ["add"] }),
			methods("add"),
			"t.ticks",
		);
		expect(diamond.ticks.find(({ name }) => name === "top")).toMatchObject({
			closure: ["base", "left", "right", "top"],
			members: ["add"],
		});
		expect(() => versionTicks(declared({ a: ["b"], b: ["c"], c: ["a"] }), methods(), "t.ticks")).toThrow(
			"t.ticks.c.gives: a cycle of ticks (a → b → c → a)",
		);
		expect(() => versionTicks(declared({ a: ["nope"] }), methods(), "t.ticks")).toThrow(
			't.ticks.a.gives: "nope" is no member or tick',
		);
	});
});

describe("tickMapping and ticksOf", () => {
	const V1 = remote("ticks.docs", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		methods: { add: method(str()), remove: method(str()) },
		ticks: { write: { label: tickLabel("write"), gives: ["add", "remove"] }, export: {} },
	});
	const V2 = evolve(V1, (e) =>
		e
			.renameTick("export", "download")
			.splitTick("write", { compose: { gives: ["add"] }, prune: { label: tickLabel("prune"), gives: ["remove"] } }),
	);

	it("maps an older version's ticks to the current ones; the current version to itself", () => {
		expect(tickMapping(V2, 1)).toEqual(
			new Map([
				["export", ["download"]],
				["write", ["compose", "prune"]],
			]),
		);
		expect(tickMapping(V2, 2)).toEqual(
			new Map([
				["compose", ["compose"]],
				["download", ["download"]],
				["prune", ["prune"]],
			]),
		);
		// The same map at every call: composed at declaration.
		expect(tickMapping(V2, 1)).toBe(tickMapping(V2, 1));
	});

	it("is undefined for a version the history lacks: newer, or before a new base", () => {
		const base = remote("ticks.docs", { version: 5, params: {}, hostAddress: () => Server(), ticks: { read: {} } });
		expect([tickMapping(V2, 3), tickMapping(base, 4), tickMapping(base, 1)]).toEqual([
			undefined,
			undefined,
			undefined,
		]);
	});

	// Found by the review of round 1 (keeper 3): the issue's case "re-added name not mapped".
	it("maps a tick removed and added again later under its name to none: the new tick is no image of the old", () => {
		const V3 = evolve(V2, (e) => e.removeTick("download"));
		const V4 = evolve(V3, (e) => e.addTick("download", { gives: ["add"] }));
		expect([tickMapping(V4, 1)?.get("export"), tickMapping(V4, 2)?.get("download")]).toEqual([[], []]);
		expect(tickMapping(V4, 4)?.get("download")).toEqual(["download"]);
	});

	// Found by the review of round 1 (Astra 4): a lookup walked the history, on every stored row it mapped.
	it("finds a version by its distance from the base, reading no other version (cost guard)", () => {
		const base = remote("ticks.long", { version: 3, params: {}, hostAddress: () => Server(), ticks: { read: {} } });
		let long: Contract = base;
		for (let step = 0; step < 23; step++) long = evolve(long, (e) => e);
		const counted = countVersionReads(long);
		expect([tickMapping(long, 26)?.get("read"), tickMapping(long, 4)?.get("read")]).toEqual([["read"], ["read"]]);
		expect([tickMapping(long, 27), tickMapping(long, 2), tickMapping(long, 3.5)]).toEqual([
			undefined,
			undefined,
			undefined,
		]);
		// One read of the base's version per lookup.
		expect(counted.reads).toBe(5);
	});

	it("lists the current ticks sorted, with their labels and what they give", () => {
		expect(ticksOf(V2).map(({ name, label, gives }) => ({ name, label, gives }))).toEqual([
			{ name: "compose", label: undefined, gives: ["add"] },
			{ name: "download", label: undefined, gives: [] },
			{ name: "prune", label: tickLabel("prune"), gives: ["remove"] },
		]);
		expect(ticksOf(V1).map(({ name }) => name)).toEqual(["export", "write"]);
	});
});
