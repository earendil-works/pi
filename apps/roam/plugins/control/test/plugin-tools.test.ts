// The plugin tools kind on the server (`plugin-tools.ts`, data.md): a store whose switches the kind's version 1 wrote
// (its value at version 1) opened with version 2 reads them as written, the new switch `errors` on; version 2 switches
// `errors` off; a holder of version 1 reads, and is answered, the switches it knows alone.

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
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { ids, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { world } from "../../../test/things/world.ts";
import { PLUGIN_SWITCHES_V1, PluginToolsKind, PluginToolsKindV1 } from "../contract.ts";
import { controlPlugin } from "../plugin.ts";
import { servePluginTools } from "../plugin-tools.ts";

/** The control plugin's folder. */
const CONTROL = fileURLToPath(new URL("../", import.meta.url));

/** The switches value as version 1 declared it: the same document as version 2's. */
const SwitchesV1 = controlPlugin.thingValue(PluginToolsKindV1, "switches", switchesValue(PLUGIN_SWITCHES_V1));

/** The plugin tools served as version 1 served them. */
const SERVED_V1 = defineFacet((host) => serveToolSwitches(host, PluginToolsKindV1, PLUGIN_SWITCHES_V1, SwitchesV1));

describe("the plugin tools' switches of version 1", () => {
	it("are read by version 2 as written, errors on; its holders of version 1 see the switches they know alone", async () => {
		const old = await kindServer(
			{ name: "pi.control", root: CONTROL, server: SERVED_V1 },
			PluginToolsKindV1,
			context,
		);
		let seeded: string;
		let pi: WorkspaceId;
		let ann: PiRoamPrincipal;
		try {
			pi = old.pi;
			const one = await old.host.get(OneThing, { kind: PluginToolsKindV1.name }, context);
			seeded = await until(one.thing, (id) => id !== "", within("the seeded plugin tools", context));
			ann = await old.person("Ann");
			await old.role(pi, pi, { kind: "person", person: ann.person }, "editor");
			await old.holding(ann, pi, ids.thing(seeded, PluginToolsKindV1), async (ref, ctx) => {
				await withTicks(ref, "edit")!.switchTool({ tool: "list", on: false }, ctx);
			});
		} finally {
			await old.world.stop(context);
		}
		const thing = ids.thing(seeded, PluginToolsKind);
		const next = await world(
			context,
			[{ name: "pi.control", facet: defineFacet((host) => servePluginTools(host)) }],
			{ at: old.world.path },
		);
		try {
			const read = await next.host.root(
				async (ctx) => {
					const now = withTicks(await ctx.get(PluginToolsKind.contract, { workspace: pi, thing }), "edit")!;
					const before = await until(now.disabled, (off) => off.length > 0, within("the switches", ctx));
					const written = await now.switchTool({ tool: "errors", on: false }, ctx);
					const older = withTicks(await ctx.get(PluginToolsKindV1.contract, { workspace: pi, thing }), "edit")!;
					await until(older.disabled, (off) => off.length === 1, within("version 1's switches", ctx));
					return { before, written, older: older.disabled.value };
				},
				context,
				{ principal: ann },
			);
			assert.deepEqual(read, { before: ["list"], written: ["errors", "list"], older: ["list"] });
		} finally {
			await next.close(context);
		}
	});
});
