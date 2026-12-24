// What the things components' tests do to a case's server beside its things: the Pi's own config files, a change of
// what a thing runs, and a plugin switched off. The administrator's files: `devicePolicy` (`../component-world.node.ts`).

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type PluginName, type ThingId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { caseServer } from "../../src/api/v1/testing/in-page/case-server.ts";

/** Writes this Pi's config file `file` (`pi.json`, `mcp.json`), as its owner does; in force once the server read it. */
export async function piFile(file: string, content: object): Promise<void> {
	await writeFile(join(caseServer().dataDir, file), JSON.stringify(content), { mode: 0o600 });
}

/** Begins a change of what `thing` runs, as its kind's server does: the thing is being checked until that settles. */
export async function beginChange(thing: ThingId): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		await (await ctx.get(Things, {})).markRuns({ thing }, context);
	}, context);
}

/** Switches plugin `plugin` off, as an owner does: its kinds are registered no more. The case's server is its alone then. */
export async function switchOff(plugin: PluginName): Promise<void> {
	const { value: runtime } = await caseServer().host.registry(ServerRuntime, context);
	const answer = await runtime.plugins.change(
		{ kind: "switch", request: { plugins: [plugin], on: false, others: "leave" } },
		context,
	);
	if (answer.kind !== "delivered") throw new Error(`switchOff ${plugin}: ${JSON.stringify(answer)}`);
}
