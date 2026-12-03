// The setup of the backup target tests: the plugin's server facet with the plugins it reaches (the things plugin for
// the owner, the sessions and environments plugins for the machines), the owner, this device's machine id, the data
// directory and a folder of the test's own; and the owner's calls on where backups go.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type P3Principal, type PluginFacet } from "@earendil-works/p3/v1";
import { OneThing, ServerRuntime } from "@earendil-works/p3/v1/server";
import { testPlugin } from "@earendil-works/p3/v1/testing";
import { MACHINE_KIND } from "../../environments/contract.ts";
import environmentsServer from "../../environments/server.ts";
import { seeded } from "../../environments/test/seeded.ts";
import { SessionKind } from "../../sessions/kind.ts";
import sessionsServer from "../../sessions/server.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { make } from "../../things/kind-server.ts";
import thingsServer from "../../things/server.ts";
import { Backups, type ChosenTarget, type TargetChoice } from "../contract.ts";
import { BackupTargets, type Opened } from "../targets.ts";

/** The plugin's directory. */
const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** What a target test gets. */
export type TargetWorld = {
	readonly t: Awaited<ReturnType<typeof testPlugin>>;
	readonly owner: P3Principal;
	/** This device's machine id. */
	readonly machine: string;
	readonly dataDir: string;
	/** A folder of the test's own, removed after it. */
	readonly folder: string;
};

/** Runs `test` on the plugin's server facet, with `more` stubs beside the plugins it reaches. */
export async function withTargets(
	test: (world: TargetWorld) => Promise<void>,
	more: readonly PluginFacet<P3Principal>[] = [],
): Promise<void> {
	const stubs = [
		{ name: "@earendil-works/p3-things", facet: thingsServer },
		{ name: "@earendil-works/p3-sessions", facet: sessionsServer },
		{ name: "@earendil-works/p3-environments", facet: environmentsServer },
		...more,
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
export function setTarget({ t, owner }: TargetWorld, choice: TargetChoice | null): Promise<null> {
	return t.root(async (ctx) => (await ctx.get(Backups, {})).setTarget(choice, ctx), context, { principal: owner });
}

/** Where backups go, as the owner sees it: the chosen target with its id. */
export function targetOf({ t, owner }: TargetWorld): Promise<ChosenTarget | null> {
	return t.root(async (ctx) => (await ctx.get(Backups, {})).target.value, context, { principal: owner });
}

/** A session named `name`, made as server code makes one (a session workspace in Pi): its id. */
export function madeSession({ t }: TargetWorld, name: string): Promise<string> {
	return t.root(async (ctx) => {
		const things = await ctx.get(ThingsStore, {});
		const [pi] = (await things.workspaces.children.page({ parent: "" }, 1, ctx)).items;
		const by = { kind: "plugin", plugin: "test" } as const;
		return make(SessionKind, { name, workspace: pi!.workspace, by, input: {} }, ctx);
	}, context);
}

/** Opens target type `type` with `settings` through the registry, as the uploads will. */
export async function opened({ t }: TargetWorld, type: string, settings: unknown): Promise<Opened> {
	const found = (await t.host.registry(BackupTargets, context)).value.get(type)!.value;
	return found.open(settings, context);
}
