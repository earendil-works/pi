// The Pi's backup in a component test, in the test process: where it goes and whether it is on, written as the plugin's own
// store takes them, and the states sessions' workers report, said by the case in their place.

import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer, ids } from "@earendil-works/pi-roam/v1/testing";
import { lockedOn } from "../../../test/things/kind-server.ts";
import { BackupKind, type BackupState } from "../contract.ts";
import { BackupStore } from "../store.ts";

/** Makes the folder `backups` in This device's home and has the Pi's backup go there: the folder's path. */
export async function backsUpTo(machine: MachineId): Promise<string> {
	const path = join(await realpath(caseServer().home), "backups");
	await mkdir(path, { recursive: true });
	const store = await caseServer().host.get(BackupStore, {}, context);
	await store.setTarget({ type: "folder", settings: { machine, path } }, context);
	return path;
}

/** Turns the Pi's backup on, as one that was on before backups were coming soon. */
export async function turnedOn(): Promise<void> {
	await (await caseServer().host.get(BackupStore, {}, context)).setEnabled(true, context);
}

/** Answers once the lock a policy asks for on the backup is in force: while it is applied, nobody holds the backup. */
export async function lockInForce(): Promise<void> {
	await lockedOn(caseServer().host, BackupKind.name, "the backup's lock in force");
}

/** Makes sessions `Session 0` to `Session <count - 1>` in `workspace`, in that order. */
export async function sessionsIn(workspace: WorkspaceId, count: number): Promise<readonly SessionId[]> {
	const by = { kind: "plugin", plugin: ids.plugin("pi.testing") } as const;
	return caseServer().host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const made: SessionId[] = [];
		for (let at = 0; at < count; at++) {
			const input = { model: null, location: null };
			const name = `Session ${at}`;
			made.push(
				sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name, input, by }, ctx)).workspace),
			);
		}
		return made;
	}, context);
}

/**
 * Reports `state` for each of `sessions` at the chosen target, as its worker does; since the time of its place among
 * them from `from` on, so a list shows them in that order.
 */
export async function report(sessions: readonly SessionId[], state: BackupState, from = 0): Promise<void> {
	const store = await caseServer().host.get(BackupStore, {}, context);
	for (const [at, session] of sessions.entries())
		await store.report({ session, status: { state, reportedAt: ids.epochMs(from + at) } }, context);
}
