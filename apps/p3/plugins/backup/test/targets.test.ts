// Where backups go (plugin tier): the owner's choice of target, checked against its kind's settings and opened once,
// refused with why and the last good choice kept; the folder target on This device (a hand is the same code through
// its machine's environment), which writes slots into the folder, never makes a missing one, and names them with this
// Pi's device, kept in the data directory and made once.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type P3Principal } from "@earendil-works/p3/v1";
import { OneThing, ServerRuntime } from "@earendil-works/p3/v1/server";
import { testPlugin } from "@earendil-works/p3/v1/testing";
import { MACHINE_KIND } from "../../environments/contract.ts";
import environmentsServer from "../../environments/server.ts";
import { seeded } from "../../environments/test/seeded.ts";
import sessionsServer from "../../sessions/server.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import thingsServer from "../../things/server.ts";
import { refused } from "../../things/test/kind-server.ts";
import { Backups, type TargetChoice } from "../contract.ts";
import { deviceId } from "../device.ts";
import { BackupTargets, type Opened } from "../targets.ts";

/** The plugin's directory. */
const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

type Tested = Awaited<ReturnType<typeof testPlugin>>;

/** What a test gets: the plugin, the owner, This device's machine id, the data directory and a folder of its own. */
type World = {
	readonly t: Tested;
	readonly owner: P3Principal;
	readonly machine: string;
	readonly dataDir: string;
	readonly folder: string;
};

/** The plugin's server facet with the things, sessions and environments plugins (who the owner is; the machines). */
async function withTargets(test: (world: World) => Promise<void>): Promise<void> {
	const stubs = [
		{ name: "@earendil-works/p3-things", facet: thingsServer },
		{ name: "@earendil-works/p3-sessions", facet: sessionsServer },
		{ name: "@earendil-works/p3-environments", facet: environmentsServer },
	];
	const t = await testPlugin(PLUGIN, { kind: "server", stubs }, context);
	const folder = await mkdtemp(join(tmpdir(), "p3-backup-target-"));
	try {
		const [person] = await t.root(
			async (ctx) => (await (await ctx.get(ThingsStore, {})).persons.owners.page({}, 1, ctx)).items,
			context,
		);
		const machine = await t.root(
			async (ctx) => seeded(await ctx.get(OneThing, { kind: MACHINE_KIND }), ctx),
			context,
		);
		const { dataDir } = (await t.host.registry(ServerRuntime, context)).value;
		const owner: P3Principal = { kind: "person", id: person!.person, name: person!.name };
		await test({ t, owner, machine, dataDir, folder });
	} finally {
		await t.close(context);
		await rm(folder, { recursive: true, force: true });
	}
}

/** Sets where backups go, as the owner. */
function setTarget({ t, owner }: World, choice: TargetChoice | null): Promise<null> {
	return t.root(async (ctx) => (await ctx.get(Backups, {})).setTarget(choice, ctx), context, { principal: owner });
}

/** Where backups go, as the owner sees it. */
function targetOf({ t, owner }: World): Promise<TargetChoice | null> {
	return t.root(async (ctx) => (await ctx.get(Backups, {})).target.value, context, { principal: owner });
}

/** Opens the folder `path` on machine `machine` through the registry, as the uploads will. */
async function openFolder({ t }: World, machine: string, path: string): Promise<Opened> {
	const folder = (await t.host.registry(BackupTargets, context)).value.get("folder")!.value;
	return folder.open({ machine, path }, context);
}

describe("the owner's choice of target", () => {
	it("starts unset; a folder on This device is kept, and null clears it", async () => {
		await withTargets(async (world) => {
			assert.equal(await targetOf(world), null);
			const choice = { type: "folder", settings: { machine: world.machine, path: world.folder } };
			await setTarget(world, choice);
			assert.deepEqual(await targetOf(world), choice);
			await setTarget(world, null);
			assert.equal(await targetOf(world), null);
		});
	});

	it("refuses a kind not installed, settings that do not fit and a folder that does not open, keeping the last", async () => {
		await withTargets(async (world) => {
			const good = { type: "folder", settings: { machine: world.machine, path: world.folder } };
			await setTarget(world, good);
			const file = join(world.folder, "a-file");
			await writeFile(file, "");
			// Each refused with the message saying why: the kind, its settings, then what opening it found.
			const folder = (settings: object): TargetChoice => ({ type: "folder", settings });
			const cases: readonly (readonly [TargetChoice, string])[] = [
				[{ type: "s3", settings: {} }, "noTargetType"],
				[folder({ path: world.folder }), "badTargetSettings"],
				[folder({ machine: world.machine, path: "relative/path" }), "notAbsolute"],
				[folder({ machine: world.machine, path: join(world.folder, "missing") }), "folderMissing"],
				[folder({ machine: world.machine, path: file }), "notAFolder"],
				[folder({ machine: world.machine, path: join(world.dataDir, "backups") }), "insidePiData"],
				[folder({ machine: "no-such-machine", path: world.folder }), "machineUnavailable"],
			];
			for (const [choice, key] of cases) await refused(setTarget(world, choice), "invalid", key);
			assert.deepEqual(await targetOf(world), good);
		});
	});
});

describe("the folder target", () => {
	it("writes a slot into the folder, named with this Pi's device, the same at every open", async () => {
		await withTargets(async (world) => {
			const opened = await openFolder(world, world.machine, world.folder);
			assert.equal(opened.kind, "open");
			if (opened.kind !== "open") return;
			const { remote, device } = opened.target;
			async function* body() {
				yield new Uint8Array([1, 2, 3]);
			}
			assert.deepEqual(await remote.putBatch("s1", 0, 3, device, body(), context), { type: "created" });
			assert.ok(existsSync(join(world.folder, "s1", "slots", `${"0".padStart(16, "0")}.json`)));
			const stored = JSON.parse(await readFile(join(world.dataDir, "backup-device.json"), "utf8"));
			assert.deepEqual(stored, { device });
			const again = await openFolder(world, world.machine, world.folder);
			assert.equal(again.kind === "open" ? again.target.device : undefined, device);
		});
	});

	it("never makes a missing folder: it is unreachable (a drive or share not connected), and nothing is created", async () => {
		await withTargets(async (world) => {
			const missing = join(world.folder, "unplugged", "backups");
			assert.equal((await openFolder(world, world.machine, missing)).kind, "unreachable");
			assert.equal(existsSync(join(world.folder, "unplugged")), false);
		});
	});

	it("is unreachable on a machine that is not there, and invalid for a file or a path inside Pi's data", async () => {
		await withTargets(async (world) => {
			assert.equal((await openFolder(world, "no-such-machine", world.folder)).kind, "unreachable");
			const file = join(world.folder, "a-file");
			await writeFile(file, "");
			assert.equal((await openFolder(world, world.machine, file)).kind, "invalid");
			const inside = join(world.dataDir, "backups");
			await mkdir(inside, { recursive: true });
			assert.equal((await openFolder(world, world.machine, inside)).kind, "invalid");
		});
	});
});

describe("this Pi's device id", () => {
	it("is made once and kept; a file it cannot read gets a new one", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p3-backup-device-"));
		try {
			const first = await deviceId(dir, context);
			assert.equal(await deviceId(dir, context), first);
			// Torn by a power loss, edited by hand: neither is an id.
			for (const unreadable of ['{"device":', '{"device":""}']) {
				await writeFile(join(dir, "backup-device.json"), unreadable);
				const next = await deviceId(dir, context);
				assert.ok(next.length > 0 && next !== first);
				assert.equal(await deviceId(dir, context), next);
			}
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
