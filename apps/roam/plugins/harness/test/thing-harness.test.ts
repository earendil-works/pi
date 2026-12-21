// A kind's harness part (`thing-harness.ts`, target §6, §19) on a worker host with the things plugin's worker facet: a
// facet's several `thingHarness` calls go into one contribution to `pi.harness.parts`, one part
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
	type PiRoamPrincipal,
	type PluginFacet,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { Device, Remote } from "../../../test/things/devices.ts";
import { Board, Defaults } from "../../../test/things/kinds.ts";
import { workerBase } from "../../../test/things/worker-base.ts";
import type { SessionObjects } from "../harness-part.ts";
import { InterfaceHarnessParts, ThingHarnessParts, thingHarness } from "../thing-harness.ts";
import harnessParts from "../thing-parts.ts";

/** The session's objects for the parts here, which read none: the harness gives the real ones (`runtime.test.ts`). */
const NO_OBJECTS = {} as SessionObjects;

let host: Host<PiRoamPrincipal> | undefined;
let errors: HostError[] = [];

afterEach(async () => {
	await host?.close(context);
	host = undefined;
	errors = [];
});

/** A worker host with the things plugin's worker facet and `more`. */
async function workerHost(more: readonly PluginFacet<PiRoamPrincipal>[]): Promise<Host<PiRoamPrincipal>> {
	host = createHost<PiRoamPrincipal>({ readyTimeout: 2000, onError: (error) => errors.push(error) });
	const loaded = await host.load(
		[...workerBase(() => host!), { name: "test.harness-parts", facet: harnessParts }, ...more],
		context,
	);
	assert.deepEqual(loaded.failed, []);
	return host;
}

describe("a kind's harness part", () => {
	it("collects a facet's kinds into one contribution, one part per kind, called with the held things", async () => {
		const facet = defineFacet((_host, self) => {
			thingHarness(self, Board, (things) => ({ description: `${things.length} boards` }));
			thingHarness(self, Defaults, () => ({}));
		});
		const worker = await workerHost([{ name: "test-board", facet }]);
		const parts = (await worker.registry(ThingHarnessParts, context)).value;
		assert.deepEqual([...parts.keys()].sort(), [Board.name, Defaults.name]);
		assert.equal(parts.get(Board.name)?.plugin, "test-board");
		assert.equal(parts.get(Board.name)?.value.part?.([], NO_OBJECTS).description, "0 boards");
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
				return { description: offered.join(", ") };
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
		// The registry keeps every kind's part as any kind's: handed as the holding hands them.
		const things = [
			held({ doUse: async () => "" }),
			held({ doUse: async () => "", setAddress: async () => null }),
		] as never;
		assert.equal(part(things, NO_OBJECTS).description, "test.device use -, test.device use edit");
		assert.deepEqual(errors, []);
	});

	it("refuses a part answering a field a part has not, a dropped `namespace` included (types)", () => {
		const declare = (self: Parameters<typeof thingHarness>[0]) => {
			// @ts-expect-error `namespace` is no field of a part (its kind's namespace is the harness's, from `description`).
			thingHarness(self, Board, () => ({ namespace: { name: "board", description: "Boards." } }));
			// @ts-expect-error neither in one branch of a part's answer.
			thingHarness(self, Board, (things) => (things.length > 0 ? { description: "Boards.", tool: [] } : {}));
			// A union from helpers: an arm's own field counts though the other arm lacks it.
			const silent = () => ({ instructions: "None yet." });
			const active = () => ({ description: "Boards.", namespace: { name: "boards" } });
			// @ts-expect-error one arm answers the dropped `namespace`.
			thingHarness(self, Board, (things) => (things.length > 0 ? active() : silent()));
			thingHarness(self, Board, () => ({ description: "Boards.", tools: [] }));
		};
		assert.equal(typeof declare, "function");
	});

	it("registers a kind without a part, with its data and version chain", async () => {
		const facet = defineFacet((_host, self) => thingHarness(self, Remote));
		const worker = await workerHost([{ name: "test-remote", facet }]);
		const entry = (await worker.registry(ThingHarnessParts, context)).value.get(Remote.name)?.value;
		assert.deepEqual([entry?.info, entry?.part], [Remote.info, undefined]);
	});

	it("applies interface-wide parts of two plugins both, and reports one plugin's second for the same interface", async () => {
		const part = (name: string) => () => ({ description: name });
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
			parts.map(({ plugin, value }) => [plugin, value.interface, value.part([], NO_OBJECTS).description]),
			[
				["test-files", Device.identity, "files"],
				["test-terminals", Device.identity, "terminals"],
			],
		);
		assert.ok(JSON.stringify(errors).includes("contributed twice"), JSON.stringify(errors));
	});

	it("keeps a taken kind's part of the first plugin by name and reports the second", async () => {
		const part = (name: string) =>
			defineFacet((_host, self) => thingHarness(self, Board, () => ({ description: name })));
		const worker = await workerHost([
			{ name: "test-b", facet: part("b") },
			{ name: "test-a", facet: part("a") },
		]);
		const parts = (await worker.registry(ThingHarnessParts, context)).value;
		assert.equal(parts.get(Board.name)?.plugin, "test-a");
		assert.ok(JSON.stringify(errors).includes("contributed twice"), JSON.stringify(errors));
	});
});
