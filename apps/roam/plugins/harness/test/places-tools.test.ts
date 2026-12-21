// The places and things tools kind on the server (`places-tools.ts`, data.md): a store whose switches the kind's
// version 1 wrote (its value at version 1, `ask_role` switched off) opened with version 3 reads `ask_role`'s switch as
// `ask_elevation`'s, `drop_elevation` on; a holder of version 1 reads, and is answered, the switches it knows alone,
// `ask_elevation`'s as `ask_role`'s, which it flips.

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
import { servePlacesTools } from "../places-tools.ts";
import { harnessPlugin } from "../plugin.ts";
import { switchesValue } from "../tool-switches.ts";
import { serveToolSwitches } from "../tool-switches-server.ts";

/** The harness plugin's folder. */
const HARNESS = fileURLToPath(new URL("../", import.meta.url));

/** The switches value as version 1 declared it: the same document as version 3's. */
const SwitchesV1 = harnessPlugin.thingValue(PlacesToolsKindV1, "switches", switchesValue(PLACES_SWITCHES_V1));

/** The places and things tools served as version 1 served them. */
const SERVED_V1 = defineFacet((host) => serveToolSwitches(host, PlacesToolsKindV1, PLACES_SWITCHES_V1, SwitchesV1));

describe("the places and things tools' switches of version 1", () => {
	it("are read by version 3 with ask_role's as ask_elevation's; holders of version 1 see the switches they know", async () => {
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
			seeded = await until(one.thing, (id) => id !== "", within("the seeded places tools", context));
			ann = await old.person("Ann");
			await old.role(pi, pi, { kind: "person", person: ann.person }, "editor");
			await old.holding(ann, pi, ids.thing(seeded, PlacesToolsKindV1), async (ref, ctx) => {
				const edit = withTicks(ref, "edit")!;
				await edit.switchTool({ tool: "ask_role", on: false }, ctx);
				await edit.switchTool({ tool: "move", on: false }, ctx);
			});
		} finally {
			await old.world.stop(context);
		}
		const thing = ids.thing(seeded, PlacesToolsKind);
		const next = await world(
			context,
			[{ name: "pi.harness", facet: defineFacet((host) => servePlacesTools(host)) }],
			{ at: old.world.path },
		);
		try {
			const read = await next.host.root(
				async (ctx) => {
					const now = withTicks(await ctx.get(PlacesToolsKind.contract, { workspace: pi, thing }), "edit")!;
					const before = await until(now.disabled, (off) => off.length > 0, within("the switches", ctx));
					const older = withTicks(await ctx.get(PlacesToolsKindV1.contract, { workspace: pi, thing }), "edit")!;
					await until(older.disabled, (off) => off.length > 0, within("version 1's switches", ctx));
					const seen = older.disabled.value;
					// Version 1's holder flips ask_role: version 3's ask_elevation, answered as ask_role.
					const flipped = await older.switchTool({ tool: "ask_role", on: true }, ctx);
					const after = await until(now.disabled, (off) => off.length === 1, within("ask_elevation on", ctx));
					return { before, older: seen, flipped, after };
				},
				context,
				{ principal: ann },
			);
			assert.deepEqual(
				read,
				{
					before: ["move", "ask_elevation"],
					older: ["move", "ask_role"],
					flipped: ["move"],
					after: ["move"],
				},
				"ask_role's off reads as ask_elevation's off; version 1 sees and flips it as ask_role",
			);
		} finally {
			await next.close(context);
		}
	});
});
