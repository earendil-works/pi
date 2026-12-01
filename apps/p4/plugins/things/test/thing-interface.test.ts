// An interface's owner (`thing-interface.ts`, target §7): `thingInterface` registers the interface's history (every
// version's identity) in `ThingInterfaces` by its plugin; a second plugin owning the name fails to load, and so does a
// plugin serving a kind of an interface's name (one name, one `<name>.kind` object).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, oneOf } from "@earendil-works/p4/v1";
import { ThingInterfaces } from "../contract.server.ts";
import { defineInterface, evolveInterface } from "../interface.ts";
import { defineThing } from "../kind.ts";
import { thingInterface } from "../thing-interface.ts";
import { thingServer } from "../thing-server.ts";
import { type World, world } from "./world.ts";

const label = (key: string) => ({ namespace: "test", key, params: [] });

const DeviceV1 = defineInterface("test.device", {
	version: 1,
	state: { status: oneOf("ready", "unavailable") },
	ticks: { use: { label: label("use"), for: "people" } },
});
const DeviceV2 = evolveInterface(DeviceV1, (e) => e.addTick("watch", { label: label("watch") }));

const owner = defineFacet((host) => thingInterface(host, DeviceV2));

let w: World | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

describe("an interface's owner", () => {
	it("registers the interface's history by its plugin", async () => {
		w = await world(context, [{ name: "test-machines", facet: owner }]);
		const entry = (await w.host.registry(ThingInterfaces, context)).value.get("test.device");
		assert.equal(entry?.plugin, "test-machines");
		assert.deepEqual(entry?.value, { name: "test.device", versions: [DeviceV1.identity, DeviceV2.identity] });
	});

	it("is one plugin: a second owner fails to load, naming the first", async () => {
		await assert.rejects(
			world(context, [
				{ name: "test-machines", facet: owner },
				{ name: "test-other", facet: owner },
			]),
			(error: Error) => String(error.cause).includes(`test.device.kind is served twice (plugin "test-machines")`),
		);
	});

	it("shares no name with a kind: a kind of an interface's name fails to load", async () => {
		const Same = defineThing("test.device", { version: 1, ticks: {} });
		const kind = defineFacet((host) => thingServer(host, Same, { implement: () => ({}) }));
		await assert.rejects(
			world(context, [
				{ name: "test-machines", facet: owner },
				{ name: "test-same", facet: kind },
			]),
			(error: Error) => String(error.cause).includes(`test.device.kind is served twice (plugin "test-machines")`),
		);
	});
});
