// The Radius target end to end, against a real Radius (its gateway, the account's Durable Object and R2): a Pi on
// Pi Roam's real server, signed in to Radius through the radius-access test plugin, backs up two sessions and a third
// it then deletes to the owner's account; Radius lists each with its slots (stamped with this Pi's device), the deleted
// one gone, and the server store's history published. The restore of that device into a new data directory
// gives the two sessions (the deleted one not), and a server started there goes on uploading one of them in the same
// history, its new slot stamped with the new Pi's device. The account may hold other Pis' sessions: the restore names
// this one's device.
//
// Run by hand, against an account whose backups keep its test sessions (their server stores stay):
//   PI_ROAM_RADIUS_E2E_KEY_FILE=<a file holding an API key with the `personal` scope> \
//   PI_ROAM_RADIUS_E2E_ORGANIZATION=<its organization's id> [PI_ROAM_RADIUS_E2E_GATEWAY=https://radius.pi.dev] \
//   node --conditions=source --disable-warning=ExperimentalWarning --test plugins/backup/test/radius-e2e.test.ts
// Skipped without the two variables.

import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	type WithTicks,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, NodeExecutionEnv, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type TestServer,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { BackupProbe } from "../../../test/plugins/backup-probe/contract.ts";
import { eventually } from "../../../test/until.ts";
import { BackupKind } from "../contract.ts";
import { BackupDevice } from "../device.ts";
import { RadiusSyncRemote } from "../radius-remote.ts";
import { restorePi } from "../restore.ts";
import { oneOf } from "./backup-world.ts";

const KEY_FILE = process.env.PI_ROAM_RADIUS_E2E_KEY_FILE;
const ORGANIZATION = process.env.PI_ROAM_RADIUS_E2E_ORGANIZATION;
const GATEWAY = process.env.PI_ROAM_RADIUS_E2E_GATEWAY ?? "https://radius.pi.dev";

/** The probe plugin: a session worker's writer. */
const PROBE = fileURLToPath(new URL("../../../test/plugins/backup-probe/", import.meta.url));

/**
 * The radius-access test plugin: this Pi's Radius access from `PI_ROAM_TEST_RADIUS_ACCESS` (a real Radius's bearer, which
 * the radius plugin's device-code sign-in can't take in a test); the radius plugin is left out, so it is the one.
 */
const RADIUS_ACCESS = fileURLToPath(new URL("../../../test/plugins/radius-access/", import.meta.url));

/** The built-in left out: the radius plugin, whose own Radius access would come first. */
const LEAVE_OUT = ["radius"];

/** Who makes the test's sessions. */
const BY = { kind: "plugin", plugin: ids.plugin("roam-test-backup-probe") } as const;

/** Runs `fn` with the backup thing held by `t`'s owner (Manage). */
async function asOwner<T>(
	t: TestServer,
	fn: (backup: WithTicks<typeof BackupKind.contract, ["manage"]>) => Promise<T>,
): Promise<T> {
	const { person, name } = await machineOwner(t, context);
	const owner: PiRoamPrincipal = { kind: "person", person, name };
	const client = await t.client(owner, context);
	try {
		const pi = await (await t.host.get(Things, {}, context)).pi({}, context);
		const ref = await client.get(
			BackupKind.contract,
			{ workspace: pi, thing: await oneOf(t, BackupKind.name) },
			context,
		);
		const manage = withTicks(ref, "manage");
		if (manage === undefined) throw new Error("radius e2e: the owner holds the backup thing without Manage");
		return await fn(manage);
	} finally {
		await client.close(context);
	}
}

/** Makes session `name` in Pi, as the test's own server code; its id. */
async function newSession(t: TestServer, name: string): Promise<SessionId> {
	return t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const input = { model: null, location: null };
		const made = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input, by: BY }, ctx);
		return sessionOf(made.workspace);
	}, context);
}

/** Commits row `n` to session `session`'s store, through its worker (started for it). */
async function write(t: TestServer, session: SessionId, n: number): Promise<void> {
	await t.host.root(async (ctx) => (await ctx.get(BackupProbe, { session })).write(n, ctx), context);
}

/** This Pi's backup device: its server id at Radius. */
async function deviceOf(t: TestServer): Promise<string> {
	return (await t.host.get(BackupDevice, {}, context)).device.value;
}

describe("the Radius target", { skip: KEY_FILE === undefined || ORGANIZATION === undefined }, () => {
	it("backs up to the account, and a new Pi restored from it goes on in the same history", async () => {
		const token = (await readFile(KEY_FILE!, "utf8")).trim();
		process.env.PI_ROAM_TEST_RADIUS_ACCESS = JSON.stringify({ gateway: GATEWAY, organization: ORGANIZATION, token });
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-radius-e2e-")));
		// Workers stay up past their first flush (the test server's 300 ms would stop them first).
		const first = await testServer({ plugins: [PROBE, RADIUS_ACCESS], leaveOut: LEAVE_OUT, idleMs: 30_000 }, context);
		let second: TestServer | undefined;
		try {
			const device = await deviceOf(first);
			// The account as this Pi's server id sees it: what Radius holds, read through the same routes.
			const radius = new RadiusSyncRemote(async () => ({ gateway: GATEWAY, serverId: device, token }));
			await asOwner(first, async (backup) => {
				await backup.setTarget({ type: "radius", settings: { organization: ORGANIZATION } }, context);
				await backup.setEnabled(true, context);
			});
			const sessions: SessionId[] = [];
			for (const name of ["one", "two", "gone"]) {
				const session = await newSession(first, `radius e2e ${name}`);
				await write(first, session, 1);
				const listed = await eventually(
					() => radius.list(session, context),
					(listing) => listing.batches.length > 0,
				);
				assert.equal(listed.batches[0]?.device, device, "Radius stamps the slot with this Pi's device");
				sessions.push(session);
			}
			const [one, two, gone] = sessions as [SessionId, SessionId, SessionId];
			await (await thingsStore(first.host, context)).removeWorkspace({ workspace: gone }, context);
			await eventually(
				() => radius.list(gone, context),
				(listing) => listing.batches.length === 0,
			);
			// The server store up to date, its deletion of "gone" included: its bookmark at its latest commit.
			const serverStore = (await first.host.registry(ServerRuntime, context)).value.store;
			const targetId = (await asOwner(first, async (backup) => backup.target.value))!.target;
			const bookmark = join(first.dataDir, "backup", targetId, `server-${device}.json`);
			await eventually(
				async () => JSON.parse(await readFile(bookmark, "utf8").catch(() => "{}")).syncedHead,
				(head) => head === serverStore.lastSeq,
			);
			const before = (await radius.list(one, context)).batches.length;
			await first.close(context);

			const restored = join(dir, "restored");
			const done = await restorePi(restored, radius, new NodeExecutionEnv({ cwd: dir }), context, device);
			assert.deepEqual([...done.sessions].sort(), [one, two].sort(), "the two sessions, the deleted one not");
			second = await testServer(
				{ plugins: [PROBE, RADIUS_ACCESS], leaveOut: LEAVE_OUT, dataDir: restored, idleMs: 30_000 },
				context,
			);
			const things = await second.host.get(Things, {}, context);
			const found = await things.archivedOf({ workspaces: [one, two, gone] }, context);
			assert.deepEqual(
				found.map(({ workspace, archived }) => `${workspace} ${archived}`).sort(),
				[`${one} false`, `${two} false`].sort(),
			);
			// A new commit goes up after what it had, in the same history, stamped with the new Pi's device.
			const newDevice = await deviceOf(second);
			assert.notEqual(newDevice, device, "the restored Pi has a device of its own");
			await write(second, one, 2);
			const after = await eventually(
				() => radius.list(one, context),
				(listing) => listing.batches.length > before,
			);
			assert.equal(after.batches.at(-1)?.device, newDevice, "the new slot is the restored Pi's");
		} finally {
			await (second ?? first).close(context).catch(() => {});
			delete process.env.PI_ROAM_TEST_RADIUS_ACCESS;
			await rm(dir, { recursive: true, force: true });
		}
	});
});
