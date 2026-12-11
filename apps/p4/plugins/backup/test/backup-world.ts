// The setup of the backup plugin's server tests (plugin tier): its server facet as production builds it, with the
// plugins it reaches (the things plugin for the owner and the backup thing, the sessions plugin for the sessions there
// are, the environments plugin for the machines), the owner, this device's machine id, Pi, the data directory and a
// folder of the test's own; and the owner's calls on the backup thing.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Host,
	idOf,
	type KindName,
	type P4Principal,
	type PluginFacet,
	type SessionId,
	sessionOf,
	type ThingId,
	until,
	type WithTicks,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids, testPlugin } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import thingsServer from "../../../src/things/server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import environmentsServer from "../../environments/server.ts";
import sessionsServer from "../../sessions/server.ts";
import { AgentStore } from "../../sessions/store.ts";
import { type BackupId, BackupKind, type ChosenTarget, type TargetChoice } from "../contract.ts";
import { BackupsList, type StateKind } from "../own.ts";
import { BackupTargets, type Opened } from "../targets.ts";

/** The plugin's directory. */
const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** What a backup test gets. */
export type BackupWorld = {
	readonly t: Awaited<ReturnType<typeof testPlugin>>;
	readonly owner: P4Principal;
	/** Pi's workspace. */
	readonly pi: WorkspaceId;
	/** This device's machine id. */
	readonly machine: ThingId;
	readonly dataDir: string;
	/** A folder of the test's own, removed after it. */
	readonly folder: string;
};

/** Runs `test` on the plugin's server facet, with `more` stubs beside the plugins it reaches. */
export async function withBackup(
	test: (world: BackupWorld) => Promise<void>,
	more: readonly PluginFacet<P4Principal>[] = [],
): Promise<void> {
	const stubs = [
		{ name: "pi.things", facet: thingsServer },
		{ name: "pi.sessions", facet: sessionsServer },
		{ name: "pi.environments", facet: environmentsServer },
		...more,
	];
	const t = await testPlugin(PLUGIN, { kind: "server", stubs }, context);
	const folder = await mkdtemp(join(tmpdir(), "p4-backup-target-"));
	try {
		const store = await t.host.get(ThingsStore, {}, context);
		const { person, name } = await store.machineOwner({}, context);
		const pi = await store.pi({}, context);
		const machine = await oneOf(t, ThisDevice.name);
		const { dataDir } = (await t.host.registry(ServerRuntime, context)).value;
		await test({ t, owner: { kind: "person", person: person, name }, pi, machine, dataDir, folder });
	} finally {
		await t.close(context);
		await rm(folder, { recursive: true, force: true });
	}
}

/** The one thing of kind `kind` in Pi, once the things layer made it, read on `host` (a test's or a server's). */
export async function oneOf({ host }: { readonly host: Host<P4Principal> }, kind: KindName): Promise<ThingId> {
	const one = await host.get(OneThing, { kind }, context);
	try {
		return await until(one.thing, (thing) => thing !== "", within(`the one ${kind}`, context));
	} finally {
		one.release();
	}
}

/** The backup thing as its Manage holder holds it: every member. */
export type Managed = WithTicks<typeof BackupKind.contract, ["manage"]>;

/** Runs `fn` with the backup thing held as `principal` (the owner by default); rejects without Manage. */
export async function asOwner<T>(
	world: BackupWorld,
	fn: (backup: Managed, ctx: Ctx<P4Principal>) => Promise<T>,
	principal: P4Principal = world.owner,
): Promise<T> {
	const thing = await oneOf(world.t, BackupKind.name);
	return world.t.root(
		async (ctx) => {
			const held = await ctx.get(BackupKind.contract, { workspace: world.pi, thing }, { readyTimeout: 500 });
			const managed = withTicks(held, "manage");
			if (managed === undefined) throw new Error("backup world: the backup thing held without Manage");
			return fn(managed, ctx);
		},
		context,
		{ principal },
	);
}

/** The sessions in state `state` as `principal` (the owner by default) reads them through `BackupsList`, in order. */
export async function listed(
	world: BackupWorld,
	state: StateKind,
	principal: P4Principal = world.owner,
): Promise<SessionId[]> {
	const backup = backupOf(await oneOf(world.t, BackupKind.name));
	return world.t.root(
		async (ctx) => {
			const list = await ctx.get(
				BackupsList,
				{ workspace: world.pi, backup, screen: "test", state },
				{ readyTimeout: 500 },
			);
			// A `listOf` member has rows while followed (ERNDL-1242): read as a page showing it does.
			return (await list.list.watch(ctx)).value.rows.map((row) => row.session);
		},
		context,
		{ principal },
	);
}

/** Sets where backups go, as the owner. */
export function setTarget(world: BackupWorld, choice: TargetChoice | null): Promise<null> {
	return asOwner(world, (backup, ctx) => backup.setTarget(choice, ctx));
}

/** Where backups go, as the owner sees it: the chosen target with its id. */
export function targetOf(world: BackupWorld): Promise<ChosenTarget | null> {
	return asOwner(world, async (backup) => backup.target.value);
}

/** Turns the Pi's backup on or off, as the owner. */
export function setEnabled(world: BackupWorld, on: boolean): Promise<null> {
	return asOwner(world, (backup, ctx) => backup.setEnabled(on, ctx));
}

/** The world's own folder on this device, as a folder target's choice. */
export function folderChoice(world: BackupWorld, path = world.folder): TargetChoice {
	return { type: "folder", settings: { machine: world.machine, path } };
}

/** Makes session `name` in Pi as server code does (no `make` rung checked), its agent thing's `made` run; its id. */
export async function newSession({ t, pi }: BackupWorld, name: string): Promise<SessionId> {
	const store = await t.host.get(ThingsStore, {}, context);
	const kind = ids.kind("pi.sessions.session");
	const session = sessionOf(await store.makeWorkspace({ kind, workspace: pi, name, input: {}, by: BY }, context));
	// Until its agent thing's `made` ran it can't be archived, as a session is once its maker sees it.
	const agents = await t.host.get(AgentStore, {}, context);
	const agentThing = (await agents.agents.ofSession.page({ session }, 1, context)).items[0]?.agentThing;
	await until(
		store.madePending,
		(pending) => !pending.some(({ thing }) => thing === agentThing),
		within(`session ${name}'s made`, context),
	);
	return session;
}

/** The backup thing `thing` (the one of `BackupKind`, read through `OneThing`) as its kind's. */
export function backupOf(thing: ThingId): BackupId {
	return idOf(BackupKind, { thing, kind: BackupKind.name })!;
}

/** Archives session `session` in Pi, as server code does. */
export async function archive({ t, pi }: BackupWorld, session: SessionId): Promise<void> {
	const store = await t.host.get(ThingsStore, {}, context);
	await store.setArchived({ parent: pi, workspace: session, archived: true }, context);
}

/** Opens target type `type` with `settings` through the registry, as the uploads will. */
export async function opened({ t }: BackupWorld, type: string, settings: unknown): Promise<Opened> {
	const found = (await t.host.registry(BackupTargets, context)).value.get(type)!.value;
	return found.open(settings, context);
}
