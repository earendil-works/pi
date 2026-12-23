// What the things components' tests do to a case's server beside its things: the Pi's own config files, and a change of
// what a thing runs. The administrator's files: `devicePolicy` (`../component-world.node.ts`).

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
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
