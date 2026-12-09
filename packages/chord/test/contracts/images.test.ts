import { describe, expect, it } from "vitest";
import { composeImages, imagesAt, sameTicks } from "../../src/contracts/images.ts";
import { type Contract, evolve, hostKind, method, remote, str, tickMapping } from "../../src/contracts/index.ts";
import { contractData } from "../../src/contracts/internal.ts";
import { expectCollected } from "../support.ts";

const Server = hostKind("server");

const V1 = remote("images.docs", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	methods: { add: method(str()), remove: method(str()) },
	ticks: { write: { gives: ["add", "remove"] }, export: {} },
});

describe("tick images across versions", () => {
	it("map each tick to itself at its own version", () => {
		expect(sameTicks(contractData(V1).versions[0]!.ticks)).toEqual(
			new Map([
				["export", ["export"]],
				["write", ["write"]],
			]),
		);
	});

	it("compose an older version's images with a later step, as a new map", () => {
		const earlier = new Map([
			["a", ["a1"]],
			["b", ["b1", "b2"]],
			["c", []],
		]);
		const later = new Map([
			["a1", ["a2"]],
			["b1", ["b1"]],
			["b2", []],
		]);
		const composed = composeImages(earlier, later);
		expect(composed).toEqual(
			new Map([
				["a", ["a2"]],
				["b", ["b1"]],
				["c", []],
			]),
		);
		expect(composed).not.toBe(earlier);
	});

	it("record a version's step only when it changed a tick name: added, removed, renamed or split", () => {
		const members = evolve(V1, (e) => e.addMethod("purge", str(), str()).changeTick("export", { gives: ["purge"] }));
		const renamed = evolve(members, (e) => e.renameTick("export", "download"));
		const added = evolve(renamed, (e) => e.addTick("audit", {}));
		const [, kept, rename, add] = contractData(added).versions;
		expect([kept!.tickStep, add!.tickStep]).toEqual([
			undefined,
			new Map([
				["download", ["download"]],
				["write", ["write"]],
			]),
		]);
		expect(rename!.tickStep?.get("export")).toEqual(["download"]);
	});
});

// Found by the review of round 2 (Fable N1, main session): every evolve composed every older version's images again.
describe("an older version's images (imagesAt)", () => {
	it("are composed on first use from the nearest newer version composed, then kept", () => {
		const V2 = evolve(V1, (e) => e.renameTick("export", "download"));
		const V3 = evolve(V2, (e) => e.splitTick("write", { compose: { gives: ["add"] }, prune: { gives: ["remove"] } }));
		const data = contractData(V3);
		expect(imagesAt(data, 0)).toEqual(
			new Map([
				["export", ["download"]],
				["write", ["compose", "prune"]],
			]),
		);
		// The same maps at every call: kept with the history.
		expect([imagesAt(data, 0), imagesAt(data, 1), imagesAt(data, 2)]).toEqual([
			imagesAt(data, 0),
			imagesAt(data, 1),
			imagesAt(data, 2),
		]);
		expect(imagesAt(data, 1)).toBe(imagesAt(data, 1));
		expect([imagesAt(data, 3), imagesAt(data, -1), imagesAt(data, 0.5)]).toEqual([undefined, undefined, undefined]);
		// Each history has its own: V2's version 1 maps to V2's ticks.
		expect(tickMapping(V2, 1)?.get("write")).toEqual(["write"]);
	});

	it("share the next version's map across a version that changed no tick name (Opus nit 3)", () => {
		let long: Contract = V1;
		for (let step = 0; step < 20; step++) long = evolve(long, (e) => e);
		const data = contractData(long);
		const current = imagesAt(data, 20);
		for (let index = 0; index < 20; index++) expect(imagesAt(data, index)).toBe(current);
	});

	it("are kept by no module-level table: collected with their history", async () => {
		const ref = (() => {
			const V2 = evolve(V1, (e) => e.renameTick("export", "download"));
			return new WeakRef(imagesAt(contractData(V2), 0)!);
		})();
		await expectCollected(ref);
	});
});
