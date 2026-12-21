// A restored Pi's kept things (target §4 "Kept things", §20 "The backup restores only a new Pi"): a Pi on Pi Roam's
// real server keeps an MCP server from its mcp.json, shares it with a person, and backs up to a folder; restored into a
// new data directory, the server started there keeps it by what that Pi's own mcp.json says now: present, the same id
// with its role row and its layer; absent, removed at the first pass; unreadable, held as it was. No credential of the
// old device is promised.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	type PiRoamPrincipal,
	type ThingId,
	type WithTicks,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	FileSystemSyncRemote,
	keyedThingId,
	NodeExecutionEnv,
	ServerRuntime,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { BackupKind } from "../contract.ts";
import { BackupDevice } from "../device.ts";
import { restorePi } from "../restore.ts";
import { oneOf } from "./backup-world.ts";

/** This Pi's mcp.json with one server, `linear`. */
const MCP_JSON = JSON.stringify({ mcpServers: { linear: { url: "https://mcp.linear.example/mcp" } } });

/** Waits until the keeper reported its newest state of `server`'s mcp.json (`pi-roam config check`). */
async function checked(server: TestServer): Promise<void> {
	const { config } = (await server.host.registry(ServerRuntime, context)).value;
	await config.check(within("the keeper's report", context));
}

/** Runs `fn` with the backup thing held by `owner` (Manage: every member). */
async function asOwner<T>(
	server: TestServer,
	owner: PiRoamPrincipal,
	fn: (backup: WithTicks<typeof BackupKind.contract, ["manage"]>) => Promise<T>,
): Promise<T> {
	const client = await server.client(owner, context);
	try {
		const pi = await (await server.host.get(Things, {}, context)).pi({}, context);
		const ref = await client.get(
			BackupKind.contract,
			{ workspace: pi, thing: await oneOf(server, BackupKind.name) },
			context,
		);
		return await fn(withTicks(ref, "manage")!);
	} finally {
		await client.close(context);
	}
}

/** Who keeps `thing` from where on `server` (`null`: gone, or not kept). */
async function keptOf(server: TestServer, thing: ThingId) {
	return (await server.host.get(Things, {}, context)).keptOf({ thing }, context);
}

describe("a restored Pi's kept things", () => {
	it("are kept by the restored Pi's own mcp.json: present the same, absent removed, unreadable held", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-kept-restore-")));
		const folder = join(dir, "backups");
		await mkdir(folder);
		const first = await testServer({}, context);
		const started: TestServer[] = [];
		try {
			await writeFile(join(first.dataDir, "mcp.json"), MCP_JSON);
			await checked(first);
			const pi = await (await first.host.get(Things, {}, context)).pi({}, context);
			// The mcp plugin's server kept under its name (a thing named by key, as a file would name it).
			const thing = keyedThingId(pi, { kind: "keyed", thingKind: "pi.mcp.server" as KindName, key: "linear" });
			assert.equal((await keptOf(first, thing))?.layer, "pi");
			const store = await thingsStore(first.host, context);
			const person = await store.createPerson(
				{ name: "Kim", madeBy: { kind: "person", person: (await machineOwner(first, context)).person } },
				context,
			);
			const by = { kind: "plugin", plugin: "roam-test" } as never;
			await store.setRole(
				{ workspace: pi, thing, party: { kind: "person", person }, role: "viewer", source: by, by },
				context,
			);
			// Backed up to the folder, its server store up to date.
			const machine = await oneOf(first, ThisDevice.name);
			const { person: ownerPerson, name } = await machineOwner(first, context);
			const owner: PiRoamPrincipal = { kind: "person", person: ownerPerson, name };
			const client = await first.client(owner, context);
			try {
				const ref = await client.get(
					BackupKind.contract,
					{ workspace: pi, thing: await oneOf(first, BackupKind.name) },
					context,
				);
				const backup = withTicks(ref, "manage")!;
				await backup.setTarget({ type: "folder", settings: { machine, path: folder } }, context);
				await backup.setEnabled(true, context);
			} finally {
				await client.close(context);
			}
			const targetId = await asOwner(first, owner, async (backup) => backup.target.value!.target);
			const serverStore = (await first.host.registry(ServerRuntime, context)).value.store;
			const ours = (await first.host.get(BackupDevice, {}, context)).device.value;
			const bookmark = join(first.dataDir, "backup", targetId, `server-${ours}.json`);
			await eventually(
				async () => JSON.parse(await readFile(bookmark, "utf8").catch(() => "{}")).syncedHead,
				(head) => head === serverStore.lastSeq,
			);
			await first.close(context);

			/** The Pi restored into a new data directory holding `mcpJson` (`undefined`: none), started. */
			const restored = async (name: string, mcpJson: string | undefined): Promise<TestServer> => {
				const at = join(dir, name);
				const remote = new FileSystemSyncRemote(new NodeExecutionEnv({ cwd: folder }), folder);
				// The first Pi's backup by its device: a restored Pi started here backs up to the folder as another one.
				await restorePi(at, remote, new NodeExecutionEnv({ cwd: dir }), context, ours);
				if (mcpJson !== undefined) await writeFile(join(at, "mcp.json"), mcpJson);
				const server = await testServer({ dataDir: at }, context);
				started.push(server);
				await checked(server);
				return server;
			};

			const present = await restored("present", MCP_JSON);
			assert.equal((await keptOf(present, thing))?.layer, "pi", "the same id, kept from the same layer");
			const rows = await (await thingsStore(present.host, context)).rolesAt(thing, context);
			assert.ok(
				rows.some(({ party }) => party.kind === "person" && party.person === person),
				"its role row came back with it",
			);

			const absent = await restored("absent", undefined);
			await eventually(
				() => keptOf(absent, thing),
				(kept) => kept === null,
			);

			const unreadable = await restored("unreadable", "{ not json");
			assert.equal((await keptOf(unreadable, thing))?.layer, "pi", "held as it was while the file can't be read");
		} finally {
			for (const server of started) await server.close(context).catch(() => {});
			await first.close(context).catch(() => {});
			await rm(dir, { recursive: true, force: true });
		}
	});
});
