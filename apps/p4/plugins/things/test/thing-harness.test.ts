// A kind's harness part (`thing-harness.ts`, target §6, §19) on a worker host with the things plugin's worker facet: a
// facet's several `thingHarness` calls go into one contribution to `p4.things.harness-parts`, one part
// per kind; a second plugin's part for a taken kind is reported and the first by plugin name keeps it; a kind
// implementing an interface takes a part as any kind, its held things typed by its merged contract; a kind registers
// without a part too (its data and version chain); interface-wide parts of several plugins are all applied, one per
// plugin and interface.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	type HostError,
	type P4Principal,
	type PluginFacet,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { InterfaceHarnessParts, ThingHarnessParts, thingHarness } from "../thing-harness.ts";
import thingsWorker from "../worker.ts";
import { Device, Remote } from "./devices.ts";
import { Board, Defaults } from "./kinds.ts";

let host: Host<P4Principal> | undefined;
let errors: HostError[] = [];

afterEach(async () => {
	await host?.close(context);
	host = undefined;
	errors = [];
});

/** A worker host with the things plugin's worker facet and `more`. */
async function workerHost(more: readonly PluginFacet<P4Principal>[]): Promise<Host<P4Principal>> {
	host = createHost<P4Principal>({ readyTimeout: 2000, onError: (error) => errors.push(error) });
	const loaded = await host.load([{ name: "p4.things", facet: thingsWorker }, ...more], context);
	assert.deepEqual(loaded.failed, []);
	return host;
}

describe("a kind's harness part", () => {
	it("collects a facet's kinds into one contribution, one part per kind, called with the held things", async () => {
		const facet = defineFacet((_host, self) => {
			thingHarness(self, Board, (things) => ({
				namespace: { name: "board", description: `${things.length} boards` },
			}));
			thingHarness(self, Defaults, () => ({}));
		});
		const worker = await workerHost([{ name: "test-board", facet }]);
		const parts = (await worker.registry(ThingHarnessParts, context)).value;
		assert.deepEqual([...parts.keys()].sort(), [Board.name, Defaults.name]);
		assert.equal(parts.get(Board.name)?.plugin, "test-board");
		const session = {
			session: ids.session("s1"),
			workspace: ids.workspace("s1"),
			makes: [],
			make: () => {
				throw new Error("not made here");
			},
			things: () => [],
			hold: () => {
				throw new Error("not held here");
			},
			location: async () => undefined,
			env: async () => undefined,
		};
		assert.equal(parts.get(Board.name)?.value.part?.([], session).namespace?.description, "0 boards");
		assert.deepEqual(errors, []);
	});

	it("takes a kind implementing an interface: its held things typed by its merged contract", async () => {
		const facet = defineFacet((_host, self) => {
			thingHarness(self, Remote, (things) => {
				// The interface's member and the kind's own, both on the held reference's type.
				const offered = things.map(({ ref, implements: face }) =>
					[face, ref.doUse === undefined ? "-" : "use", ref.setAddress === undefined ? "-" : "edit"].join(" "),
				);
				// @ts-expect-error a member neither the interface nor the kind declares
				void things[0]?.ref.shell;
				return { namespace: { name: "devices", description: offered.join(", ") } };
			});
		});
		const worker = await workerHost([{ name: "test-remote", facet }]);
		const part = (await worker.registry(ThingHarnessParts, context)).value.get(Remote.name)!.value.part!;
		const held = (ref: object) => ({
			thing: ids.thing("t"),
			workspace: ids.workspace("s1"),
			depth: 0,
			kind: Remote.name,
			implements: Device.name,
			ref,
			granted: new Set<string>(),
		});
		const session = {
			session: ids.session("s1"),
			workspace: ids.workspace("s1"),
			makes: [],
			make: () => {
				throw new Error("nothing is made here");
			},
			things: () => [],
			hold: () => {
				throw new Error("not held here");
			},
			location: async () => undefined,
			env: async () => undefined,
		};
		// The registry keeps every kind's part as any kind's: handed as the holding hands them.
		const things = [
			held({ doUse: async () => "" }),
			held({ doUse: async () => "", setAddress: async () => null }),
		] as never;
		assert.equal(part(things, session).namespace?.description, "test.device use -, test.device use edit");
		assert.deepEqual(errors, []);
	});

	it("registers a kind without a part, with its data and version chain", async () => {
		const facet = defineFacet((_host, self) => thingHarness(self, Remote));
		const worker = await workerHost([{ name: "test-remote", facet }]);
		const entry = (await worker.registry(ThingHarnessParts, context)).value.get(Remote.name)?.value;
		assert.deepEqual([entry?.info, entry?.part], [Remote.info, undefined]);
	});

	it("applies interface-wide parts of two plugins both, and reports one plugin's second for the same interface", async () => {
		const part = (name: string) => () => ({ namespace: { name, description: name } });
		const worker = await workerHost([
			{ name: "test-terminals", facet: defineFacet((_host, self) => thingHarness(self, Device, part("terminals"))) },
			{
				name: "test-files",
				facet: defineFacet((_host, self) => {
					thingHarness(self, Device, part("files"));
					thingHarness(self, Device, part("files-again"));
				}),
			},
		]);
		const parts = (await worker.registry(InterfaceHarnessParts, context)).value.get(Device.name) ?? [];
		assert.deepEqual(
			parts.map(({ plugin, value }) => [
				plugin,
				value.interface,
				value.part([], undefined as never).namespace?.name,
			]),
			[
				["test-files", Device.identity, "files"],
				["test-terminals", Device.identity, "terminals"],
			],
		);
		assert.ok(JSON.stringify(errors).includes("contributed twice"), JSON.stringify(errors));
	});

	it("keeps a taken kind's part of the first plugin by name and reports the second", async () => {
		const part = (name: string) =>
			defineFacet((_host, self) => thingHarness(self, Board, () => ({ namespace: { name, description: name } })));
		const worker = await workerHost([
			{ name: "test-b", facet: part("b") },
			{ name: "test-a", facet: part("a") },
		]);
		const parts = (await worker.registry(ThingHarnessParts, context)).value;
		assert.equal(parts.get(Board.name)?.plugin, "test-a");
		assert.ok(JSON.stringify(errors).includes("contributed twice"), JSON.stringify(errors));
	});
});
