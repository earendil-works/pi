// A kind's harness part (`thing-harness.ts`, target §6, §19) on a worker host with the things plugin's worker facet: a
// facet's several `thingHarness` calls go into one contribution to `things.harness-parts`, one part per kind; a second
// plugin's part for a taken kind is reported and the first by plugin name keeps it; the worker's shared family-member
// registry is served there; a family's kind takes a harness part too, its held things' `familyMemberPart` typed by the
// family's worker part.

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
import { FamilyMemberRegistries } from "../family.ts";
import { ThingHarnessParts, thingHarness } from "../thing-harness.ts";
import thingsWorker from "../worker.ts";
import { Device } from "./devices.ts";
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
	const loaded = await host.load([{ name: "@earendil-works/p4-things", facet: thingsWorker }, ...more], context);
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
			session: "s1",
			workspace: "s1",
			makes: [],
			make: () => {
				throw new Error("not made here");
			},
			things: () => [],
			hold: () => {
				throw new Error("not held here");
			},
			location: async () => undefined,
		};
		assert.equal(parts.get(Board.name)?.value.part([], session).namespace?.description, "0 boards");
		assert.ok((await worker.registry(FamilyMemberRegistries.worker, context)).value instanceof Map);
		assert.deepEqual(errors, []);
	});

	it("takes a family's kind: its held things' `familyMemberPart` is the family's worker part, typed", async () => {
		const facet = defineFacet((_host, self) => {
			thingHarness(self, Device, (things) => {
				// The device family's worker part is `{ shell }`: typed, not `never`.
				const shells = things.map(({ familyMemberPart }) => familyMemberPart?.shell ?? "none");
				// @ts-expect-error a worker part the family doesn't declare
				void things[0]?.familyMemberPart?.env;
				return { namespace: { name: "devices", description: shells.join(" ") } };
			});
		});
		const worker = await workerHost([{ name: "test-devices", facet }]);
		const part = (await worker.registry(ThingHarnessParts, context)).value.get(Device.name)!.value.part;
		const held = (familyMemberPart: { readonly shell: string } | undefined) => ({
			thing: "t",
			workspace: "s1",
			depth: 0,
			familyMember: "test.remote",
			familyMemberPart,
			ref: undefined as never,
			granted: new Set<string>(),
		});
		const session = {
			session: "s1",
			workspace: "s1",
			makes: [],
			make: () => {
				throw new Error("nothing is made here");
			},
			things: () => [],
			hold: () => {
				throw new Error("not held here");
			},
			location: async () => undefined,
		};
		// The registry keeps every kind's part as any kind's (its held things' parts unknown there): handed as the holding
		// hands them.
		const things = [held({ shell: "remote" }), held(undefined)] as never;
		assert.equal(part(things, session).namespace?.description, "remote none");
		assert.deepEqual(errors, []);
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
