// The places and things tools kind across its versions (`places-kind.ts`, `server.ts`; data.md): a store whose
// switches version 1 wrote (its value at version 1) opened with version 2 reads them as written, the new switches on;
// version 2 switches one of its own off; a holder of version 1 reads, and is answered, the switches it knows alone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { world } from "../../../test/things/world.ts";
import { PLACES_SWITCHES_V1, PlacesToolsKind, PlacesToolsKindV1 } from "../places-kind.ts";
import { harnessPlugin } from "../plugin.ts";
import harnessServer from "../server.ts";
import { switchesValue } from "../tool-switches.ts";
import { serveToolSwitches } from "../tool-switches-server.ts";

/** The harness plugin's folder. */
const HARNESS = fileURLToPath(new URL("../", import.meta.url));

/** The switches value as version 1 declared it: the same document as version 2's. */
const SwitchesV1 = harnessPlugin.thingValue(PlacesToolsKindV1, "switches", switchesValue(PLACES_SWITCHES_V1));

/** The places and things tools served as version 1 served them. */
const SERVED_V1 = defineFacet((host) => serveToolSwitches(host, PlacesToolsKindV1, PLACES_SWITCHES_V1, SwitchesV1));

describe("the places and things tools' switches of version 1", () => {
	it("are read by version 2 as written, its new switches on; its holders of version 1 see the switches they know alone", async () => {
		const old = await kindServer(
			{ name: "pi.harness", root: HARNESS, server: SERVED_V1 },
			PlacesToolsKindV1,
			context,
		);
		let seeded: string;
		let pi: WorkspaceId;
		let ann: PiRoamPrincipal;
		try {
			pi = old.pi;
			const one = await old.host.get(OneThing, { kind: PlacesToolsKindV1.name }, context);
			seeded = await until(one.thing, (id) => id !== "", within("the seeded places and things tools", context));
			ann = await old.person("Ann");
			await old.role(pi, pi, { kind: "person", person: ann.person }, "editor");
			await old.holding(ann, pi, ids.thing(seeded, PlacesToolsKindV1), async (ref, ctx) => {
				await withTicks(ref, "edit")!.switchTool({ tool: "remove", on: false }, ctx);
			});
		} finally {
			await old.world.stop(context);
		}
		const thing = ids.thing(seeded, PlacesToolsKind);
		const next = await world(context, [{ name: "pi.harness", facet: harnessServer }], { at: old.world.path });
		try {
			const read = await next.host.root(
				async (ctx) => {
					const now = withTicks(await ctx.get(PlacesToolsKind.contract, { workspace: pi, thing }), "edit")!;
					const before = await until(now.disabled, (off) => off.length > 0, within("the switches", ctx));
					const written = await now.switchTool({ tool: "set_role", on: false }, ctx);
					const older = withTicks(await ctx.get(PlacesToolsKindV1.contract, { workspace: pi, thing }), "edit")!;
					await until(older.disabled, (off) => off.length === 1, within("version 1's switches", ctx));
					return { before, written, older: older.disabled.value };
				},
				context,
				{ principal: ann },
			);
			assert.deepEqual(read, { before: ["remove"], written: ["remove", "set_role"], older: ["remove"] });
		} finally {
			await next.close(context);
		}
	});
});
