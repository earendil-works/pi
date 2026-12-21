// The MCP files kind's policy part on the server (`mcp-files.ts`; `kindServer`: the mcp plugin's server facet beside
// the things plugin's): Pi's switches from the files read as stored (the machine's file on, the project's off before any
// write), a write of one answered and the other kept, through the store's lock-checked write. Locked from the Pi's own
// pi.json (a real config reader): a reload of the mcp plugin while its store is held gates the new registration and
// puts it in force again, the store keeping the locked switch and refusing server code's divergent write.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, isChordError, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import {
	kindServerOn,
	lockedAnewOn,
	lockedOn,
	lockRegistration,
	valueHooksOf,
} from "../../../test/things/kind-server.ts";
import { type McpFilesId, McpFilesKind } from "../files-kind.ts";
import { McpFilesStore } from "../files-store.ts";
import { mcpPlugin } from "../plugin.ts";
import mcpServer from "../server.ts";

/** The mcp plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The mcp plugin as a kind server loads it. */
const PLUGIN = { name: mcpPlugin.name, root: ROOT, server: mcpServer };

/** Pi's MCP files on `k`, once made. */
async function seededOn(k: { readonly host: KindServer<typeof McpFilesKind>["host"] }): Promise<McpFilesId> {
	const seeded = await k.host.get(OneThing, { kind: McpFilesKind.name }, context);
	try {
		return (await until(seeded.thing, (thing) => thing !== "", within("Pi's MCP files", context))) as McpFilesId;
	} finally {
		seeded.release();
	}
}

describe("Pi's MCP files switches from the files", () => {
	// One server for the case: it writes only Pi's MCP files.
	let k: KindServer<typeof McpFilesKind>;

	before(async () => {
		k = await kindServer(PLUGIN, McpFilesKind, context);
	});

	after(() => k?.close());

	it("read as stored; a write of one answers it and keeps the other", async () => {
		const files = await seededOn(k);
		const hooks = await valueHooksOf(k.host, McpFilesKind.name);
		assert.deepEqual(await hooks.read(files), { machineFile: true, projectFile: false });
		assert.deepEqual(await hooks.apply(files, { projectFile: true }), { projectFile: { kind: "written" } });
		assert.deepEqual(await hooks.read(files), { machineFile: true, projectFile: true });
	});
});

describe("Pi's MCP files locked from the files", () => {
	let admin: string;
	let k: Awaited<ReturnType<typeof kindServerOn<typeof McpFilesKind>>>;

	before(async () => {
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-admin-")));
		k = await kindServerOn(PLUGIN, McpFilesKind, context, [], "recorded", { admin: { folder: admin } });
	});

	after(async () => {
		await k?.close();
		await rm(admin, { recursive: true, force: true });
	});

	it("stay locked across a reload of the mcp plugin while its store is held", async () => {
		const files = await seededOn(k);
		const kinds = { [McpFilesKind.name]: { value: { machineFile: false }, lock: true } };
		await writeFile(join(k.world.configDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
		await lockedOn(k.host, McpFilesKind.name, "in force");
		const before = await lockRegistration(k.host, McpFilesKind.name);
		const store = await k.host.get(McpFilesStore, {}, context);
		assert.deepEqual(await store.switches.get(files, context), { machineFile: false, projectFile: false });
		await k.reload();
		await lockedAnewOn(k.host, McpFilesKind.name, before, "in force again");
		assert.deepEqual(await store.switches.get(files, context), { machineFile: false, projectFile: false }, "kept");
		const write = await store.set({ thing: files, switches: { machineFile: true } }, context).then(
			() => "written",
			(error: unknown) => (isChordError(error) ? error.code : String(error)),
		);
		assert.equal(write, "forbidden", "server code's divergent write refused through the held store");
		store.release();
		assert.deepEqual(k.world.errors, []);
	});
});
