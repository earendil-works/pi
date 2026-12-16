// The MCP files kind's policy part on the server (`mcp-files.ts`; `kindServer`: the mcp plugin's server facet beside
// the things plugin's): Pi's switches from the files read as stored (the machine's file on, the project's off before any
// write), a write of one answered and the other kept, through the store's lock-checked write.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { type KindServer, kindServer, within } from "@earendil-works/p4/v1/testing";
import { valueHooksOf } from "../../../test/things/kind-server.ts";
import { type McpFilesId, McpFilesKind } from "../files-kind.ts";
import { mcpPlugin } from "../plugin.ts";
import mcpServer from "../server.ts";

/** The mcp plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

// One server for the file: the one case writes only Pi's MCP files.
let k: KindServer<typeof McpFilesKind>;

before(async () => {
	k = await kindServer({ name: mcpPlugin.name, root: ROOT, server: mcpServer }, McpFilesKind, context);
});

after(() => k?.close());

describe("Pi's MCP files switches from the files", () => {
	it("read as stored; a write of one answers it and keeps the other", async () => {
		const seeded = await k.host.get(OneThing, { kind: McpFilesKind.name }, context);
		const files = (await until(
			seeded.thing,
			(thing) => thing !== "",
			within("Pi's MCP files", context),
		)) as McpFilesId;
		seeded.release();
		const hooks = await valueHooksOf(k.host, McpFilesKind.name);
		assert.deepEqual(await hooks.read(files), { machineFile: true, projectFile: false });
		assert.deepEqual(await hooks.apply(files, { projectFile: true }), { projectFile: { kind: "written" } });
		assert.deepEqual(await hooks.read(files), { machineFile: true, projectFile: true });
	});
});
