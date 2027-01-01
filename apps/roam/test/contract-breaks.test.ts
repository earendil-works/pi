// What counts as a break for plugins built against a release (`src/plugin-kit/contracts/contract-breaks.ts`,
// `shape-breaks.ts`), on contracts written here: what the gate over Pi Roam's own (`released-contracts.test.ts`) rests
// on. Each change is judged for who makes the value, a plugin that contributes it or one that reads it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contractBreaks } from "../src/plugin-kit/contracts/contract-breaks.ts";
import { type PluginContract, type PluginContracts, registryAccepts } from "../src/plugin-kit/contracts/contracts.ts";
import { type Side, shapeBreaks } from "../src/plugin-kit/contracts/shape-breaks.ts";
import type { Shape, Shapes } from "../src/plugin-kit/contracts/type-shapes.ts";

/** What `before` becoming `now` breaks, for each side. */
function broken(before: Shape, now: Shape, types: readonly [Shapes, Shapes] = [{}, {}]) {
	const on = (side: Side) =>
		shapeBreaks({ shape: before, types: types[0] }, { shape: now, types: types[1] }, side, "Entry");
	return { gives: on("gives"), gets: on("gets") };
}

const members = (each: Readonly<Record<string, Shape>>): Shape => ({ members: each });

describe("a shape", () => {
	it("takes an optional member more without a break; a required one breaks who gives it", () => {
		const before = members({ name: "string" });
		assert.deepEqual(broken(before, members({ name: "string", "icon?": "string" })), { gives: [], gets: [] });
		assert.deepEqual(broken(before, members({ name: "string", icon: "string" })), {
			gives: ["Entry.icon is new and required"],
			gets: [],
		});
	});

	it("breaks both sides by a member gone, and by one of another type", () => {
		const before = members({ name: "string", size: "number" });
		const gone = ["Entry.size is gone"];
		assert.deepEqual(broken(before, members({ name: "string" })), { gives: gone, gets: gone });
		const other = ["Entry.size was number, is string"];
		assert.deepEqual(broken(before, members({ name: "string", size: "string" })), { gives: other, gets: other });
	});

	it("breaks who gives an optional member that is required now, and who reads a sure one that may be missing", () => {
		const [loose, sure] = [members({ "size?": "number" }), members({ size: "number" })];
		assert.deepEqual(broken(loose, sure), { gives: ["Entry.size is required now"], gets: [] });
		assert.deepEqual(broken(sure, loose), { gives: [], gets: ["Entry.size may be missing now"] });
	});

	it("breaks who reads a union by an answer more, who gives one by an answer less", () => {
		const [two, three] = [{ oneOf: ['"a"', '"b"'] }, { oneOf: ['"a"', '"b"', '"c"'] }];
		assert.deepEqual(broken(two, three), { gives: [], gets: ['Entry may be "c" now'] });
		assert.deepEqual(broken(three, two), { gives: ['Entry no longer takes "c"'], gets: [] });
		assert.deepEqual(broken("string", { oneOf: ["string", "null"] }), { gives: [], gets: ["Entry may be null now"] });
	});

	it("names what changed in one answer of a union, told from the others by its kind", () => {
		const of = (part: Shape) => ({ oneOf: [members({ kind: '"none"' }), part] });
		const now = of(members({ kind: '"file"', path: "string", machine: "string" }));
		assert.deepEqual(broken(of(members({ kind: '"file"', path: "string" })), now).gives, [
			"Entry.machine is new and required",
		]);
	});

	it("turns around for what a function takes: a handler given less, or asked for more, breaks", () => {
		const call = (...takes: readonly Shape[]): Shape => ({ takes, gives: "void" });
		const [less, more] = [call("string"), call("string", "number")];
		assert.deepEqual(broken(less, more), { gives: [], gets: ["Entry takes an argument 2 now"] });
		assert.deepEqual(broken(more, less), { gives: ["Entry is no longer called with its argument 2"], gets: [] });
		const given = (each: Readonly<Record<string, Shape>>) => call(members(each));
		// What the handler is handed has a member more: nothing to a handler, a break for who calls it.
		assert.deepEqual(broken(given({ a: "string" }), given({ a: "string", b: "string" })), {
			gives: [],
			gets: ["Entry(argument 1).b is new and required"],
		});
	});

	it("follows named types by what they are: a new name breaks nobody, a ring of types ends", () => {
		const tree = (name: string, extra: Readonly<Record<string, Shape>> = {}): Shapes => ({
			[`a.ts ${name}`]: members({ children: { items: { ref: `a.ts ${name}` } }, ...extra }),
		});
		const as = (name: string): Shape => ({ ref: `a.ts ${name}` });
		assert.deepEqual(broken(as("Tree"), as("Node"), [tree("Tree"), tree("Node")]), { gives: [], gets: [] });
		const grown = broken(as("Tree"), as("Tree"), [tree("Tree"), tree("Tree", { size: "number" })]);
		assert.deepEqual(grown, { gives: ["Tree.size is new and required"], gets: [] });
	});
});

describe("a contract", () => {
	const of = (contract: PluginContract): PluginContracts => ({ contracts: { "pi.voice": contract }, types: {} });
	const keys = (released: PluginContract, now: PluginContract) =>
		contractBreaks(of(released), of(now)).map(({ key }) => key);
	const object = (versions: Readonly<Record<number, string>>, ...served: readonly number[]): PluginContract => ({
		kind: "object",
		at: "contract.ts Voice",
		versions,
		served,
	});
	const registry = (version: number, entry: Shape, ...accepts: readonly number[]): PluginContract => ({
		kind: "registry",
		at: "contract.ts Voices",
		version,
		accepts,
		entry,
		value: { items: entry },
	});

	it("breaks by a released version changed in place, also one only its history has", () => {
		const released = object({ 1: "then" }, 1);
		assert.deepEqual(keys(released, object({ 1: "now" }, 1)), ["pi.voice v1: changed in place"]);
		assert.deepEqual(keys(released, object({ 1: "now", 2: "new" }, 1, 2)), ["pi.voice v1: changed in place"]);
	});

	it("breaks by a next version without the released one in accepts, a member only added too", () => {
		const released = object({ 1: "then" }, 1);
		assert.deepEqual(keys(released, object({ 1: "then", 2: "new" }, 2)), ["pi.voice v1: no longer served"]);
		assert.deepEqual(keys(released, object({ 1: "then", 2: "new" }, 1, 2)), []);
	});

	it("of an interface, which kinds serve, keeps every version in its history", () => {
		assert.deepEqual(keys(object({ 1: "then" }), object({ 1: "then", 2: "new" })), []);
		assert.deepEqual(keys(object({ 1: "then" }), object({ 2: "new" })), ["pi.voice v1: no longer served"]);
	});

	it("that is a registry breaks by its entries at the same version, by no accepts at the next", () => {
		const [then, now] = [members({ name: "string" }), members({ name: "string", size: "number" })];
		assert.deepEqual(keys(registry(1, then), registry(1, now)), [
			"pi.voice.size is new and required (a plugin gives it)",
		]);
		assert.deepEqual(keys(registry(1, then), registry(2, now)), ["pi.voice v1: no longer served"]);
		assert.deepEqual(keys(registry(1, then), registry(2, now, 1)), []);
	});

	it("that is a registry serves an older version by both mappings: who contributes, who reads", () => {
		const map = () => undefined;
		const mappings = { 1: {}, 2: { contribution: map }, 3: { value: map }, 4: { contribution: map, value: map } };
		assert.deepEqual(registryAccepts(mappings, members({ name: "string" })), [4]);
		assert.deepEqual(registryAccepts(mappings, "never"), [3, 4], "one nobody contributes to has readers alone");
	});

	it("that is a context by name breaks by what its readers no longer get", () => {
		const side = (value: Shape): PluginContract => ({ kind: "context", value, at: "side.ts" });
		const now = (value: Shape) => contractBreaks(of(side(members({ open: "string" }))), of(side(value)));
		assert.deepEqual(now(members({ open: "string", "close?": "string" })), []);
		assert.equal(now(members({ close: "string" })).length > 0, true);
	});

	it("that is gone breaks, and one that is new doesn't", () => {
		const voice = object({ 1: "then" }, 1);
		const none: PluginContracts = { contracts: {}, types: {} };
		assert.deepEqual(
			contractBreaks(of(voice), none).map(({ key }) => key),
			["pi.voice: gone"],
		);
		assert.deepEqual(contractBreaks(none, of(voice)), []);
		const served = (fingerprint: string) => ({
			...none,
			serves: { server: { objects: { "pi.voice": { 1: fingerprint } } } },
		});
		assert.deepEqual(contractBreaks(of(voice), served("then")), [], "served on, exported no more");
		assert.equal(contractBreaks(of(voice), served("other")).length, 1, "served as another");
	});
});
