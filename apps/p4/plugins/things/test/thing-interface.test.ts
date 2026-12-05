// An interface's owner (`thing-interface.ts`, target §7): `thingInterface` registers the interface's history (every
// version's identity) in `ThingInterfaces` by its plugin; a second plugin owning the name fails to load, and so does a
// plugin serving a kind or a workspace kind of an interface's name (one name, one `<name>.kind` object); an owner's
// domain registry keyed by kind follows each implementing kind's plugin (its resolver goes with an uninstall).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineRegistry,
	type KindName,
	keyedEntries,
	obj,
	oneOf,
	type TableItem,
	type ThingId,
	until,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingInterfaces } from "../contract.server.ts";
import { defineInterface, evolveInterface } from "../interface.ts";
import { defineThing } from "../kind.ts";
import { thingInterface } from "../thing-interface.ts";
import { thingServer, workspaceServer } from "../thing-server.ts";
import { defineWorkspace } from "../workspace.ts";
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
		const entry = (await w.host.registry(ThingInterfaces, context)).value.get(ids.kind("test.device"));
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

	it("shares no name with a workspace kind either", async () => {
		const Same = defineWorkspace("test.device", { leaf: true, makers: "people", input: obj({}) });
		await assert.rejects(
			world(context, [
				{ name: "test-machines", facet: owner },
				{ name: "test-same", facet: defineFacet((host) => workspaceServer(host, Same, {})) },
			]),
			(error: Error) => String(error.cause).includes(`test.device.kind is served twice (plugin "test-machines")`),
		);
	});
});

describe("an owner's domain registry, keyed by kind", () => {
	/** A domain registry the owner serves: each implementing kind's server facet contributes its resolver. */
	const Resolvers = defineRegistry<
		{ readonly kind: KindName; readonly resolve: (thing: ThingId) => string },
		ReadonlyMap<string, TableItem<{ readonly kind: KindName; readonly resolve: (thing: ThingId) => string }>>
	>("test.device-resolvers", { version: 1 });

	it("follows a kind's plugin: its resolver goes with its uninstall and comes back with it", async () => {
		const Remote = defineThing("test.remote-device", { implements: DeviceV1, version: 1, ticks: {} });
		const remote = defineFacet((host, self) => {
			thingServer(host, Remote, { implement: () => ({ status: constant("ready" as const) }) });
			self.contribute(Resolvers, { kind: Remote.name, resolve: (thing) => `ssh ${thing}` });
		});
		const machines = defineFacet((host) => {
			thingInterface(host, DeviceV2);
			host.serve(Resolvers, {
				compose: (table, { report }) => keyedEntries(table, (entry) => ({ [entry.kind]: entry }), report),
			});
		});
		w = await world(context, [
			{ name: "test-machines", facet: machines },
			{ name: "test-remote", facet: remote },
		]);
		const resolvers = await w.host.registry(Resolvers, context);
		assert.equal(resolvers.value.get(Remote.name)?.value.resolve(ids.thing("box")), "ssh box");
		await w.reload(
			"test-remote",
			context,
			defineFacet(() => {}),
		);
		await until(resolvers, (table) => !table.has(Remote.name), context);
		await w.reload("test-remote", context, remote);
		await until(resolvers, (table) => table.has(Remote.name), context);
	});
});
