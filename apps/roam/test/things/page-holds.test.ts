// The page's holds (`page-holds.ts`, `pageHold`) on a host with the things plugin's page registries: a facet's several
// calls go into its one contribution, and the registry answers every plugin's holds in plugin order, each setup's in
// the order it registered them, keyed by plugin and place, each component rendered with read tracking off under its own
// name.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	type PiRoamPrincipal,
	translationsFacet,
} from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { PageHolds } from "@earendil-works/pi-roam/v1/web/kit";
import { servePageRegistries } from "../../src/things/page-registries.ts";

/** Components standing in for holds (never rendered here). */
const First = () => null;
const Second = () => null;
const Other = () => null;

let host: Host<PiRoamPrincipal> | undefined;

afterEach(async () => {
	await host?.close(context);
	host = undefined;
});

describe("the page's holds", () => {
	it("answers every plugin's holds in plugin order, keyed by plugin and place", async () => {
		host = createHost<PiRoamPrincipal>({
			readyTimeout: 2000,
			onError: (error) => assert.fail(JSON.stringify(error)),
		});
		const things = defineFacet((served, self) => servePageRegistries(served, self));
		const two = defineFacet((_host, self) => {
			pageHold(self, First);
			pageHold(self, Second);
		});
		const one = defineFacet((_host, self) => pageHold(self, Other));
		const loaded = await host.load(
			[
				{ name: "chord.kit", facet: translationsFacet<PiRoamPrincipal>() },
				{ name: "pi.things", facet: things },
				{ name: "b-plugin", facet: two },
				{ name: "a-plugin", facet: one },
			],
			context,
		);
		assert.deepEqual(loaded.failed, []);
		const holds = (await host.registry(PageHolds, context)).value;
		assert.deepEqual(
			holds.map(({ key, plugin, component }) => [key, plugin, component.displayName]),
			[
				["a-plugin:0", "a-plugin", "Other"],
				["b-plugin:0", "b-plugin", "First"],
				["b-plugin:1", "b-plugin", "Second"],
			],
		);
	});
});
