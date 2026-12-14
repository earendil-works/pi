// A kind's end-to-end tests' server: p4's real server (`testServer`) on a copy of the built-in plugins, so a test can
// edit a kind's facet and apply it as `p4 apply` does; people given Editor in Pi, things of a kind made there, roles
// on them set, clients signed in as those people (over `/chord`, as a page), and `reload`, a real edit of a kind's
// facet (its server facet by default) and its rollout.

import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Context,
	type Host,
	type KindName,
	type P4Principal,
	type Party,
	type Role,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { ApplyResult, RolloutResult } from "@earendil-works/p4/v1/server";
import { ids, type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { BY, type Person } from "./kind-server.ts";

/** p4's real server on a copy of the built-in plugins, and what a kind's end-to-end cases do there. */
export type KindE2E = {
	readonly t: TestServer;
	/** The copy of the built-in plugins the server loads. */
	readonly root: string;
	/** Pi's workspace, the root. */
	readonly pi: WorkspaceId;
	/** Makes person `name`, put into Pi; their principal. */
	person(name: string): Promise<Person>;
	/** Makes a thing of `kind` named `name` in Pi with `input`, by the test (no maker's ticks); its id. */
	thingIn(kind: KindName, name: string, input?: unknown): Promise<ThingId>;
	/** Sets `party`'s row on `thing` in Pi to `role` (`none` included). */
	role(thing: ThingId, party: Party, role: Role): Promise<unknown>;
	/** A client signed in as `principal`. */
	client(principal: P4Principal): Promise<Host<P4Principal>>;
	/**
	 * Edits a facet of the built-in plugin in folder `folder` (Chord's name of it too), its server facet unless `facet`
	 * names another (`web.tsx`), so its built script changes, and applies it: what the apply did. A comment alone would
	 * build the same script, which reloads nothing.
	 */
	reload(folder: string, facet?: string): Promise<ApplyResult>;
	close(): Promise<void>;
};

/** The built-in plugins' folder. */
const PLUGINS = fileURLToPath(new URL("../../plugins/", import.meta.url));

/**
 * Starts p4's real server on a copy of the built-in plugins, with the plugins `plugins` names beside them (the test model
 * provider for a `testHarness`).
 */
export async function kindE2E(context: Context, plugins: readonly string[] = []): Promise<KindE2E> {
	const dir = await mkdtemp(join(tmpdir(), "p4-kind-e2e-"));
	const root = join(dir, "built-in");
	await cp(PLUGINS, root, { recursive: true });
	const t = await testServer({ builtIn: root, plugins }, context).catch(async (error: unknown) => {
		await rm(dir, { recursive: true, force: true });
		throw error;
	});
	const things = await t.host.get(ThingsStore, {}, context);
	const pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	let edits = 0;
	return {
		t,
		root,
		pi,
		person: async (name) => {
			const id = await things.createPerson({ name, madeBy: BY }, context);
			await things.setRole(
				{ workspace: pi, party: { kind: "person", person: id }, role: "editor", source: BY, by: BY },
				context,
			);
			return { kind: "person", person: id, name };
		},
		thingIn: (kind, name, input = {}) => things.make({ kind, name, workspace: pi, input, by: BY }, context),
		role: (thing, party, role) => things.setRole({ workspace: pi, thing, party, role, source: BY, by: BY }, context),
		client: (principal) => t.client(principal, context),
		reload: async (folder, facet = "server.ts") => {
			const file = join(root, folder, facet);
			// A new export each time: a second one of the same name would not build.
			edits += 1;
			await writeFile(file, `${await readFile(file, "utf8")}\nexport const RELOADED_${edits} = ${edits};\n`);
			await until(
				t.plugins,
				(marks) => marks.dirty.includes(ids.pluginPath(folder)),
				within("the watcher's marks", context),
			);
			return t.apply(context);
		},
		close: async () => {
			await t.close(context);
			await rm(dir, { recursive: true, force: true });
		},
	};
}

/** What the server's step of `applied` reloaded: the changed plugins, and how many objects of `type` restarted. */
export function restarted(applied: RolloutResult, type: string): { changed: readonly string[]; restarted: number } {
	const [host] = applied.steps.find(({ name }) => name === "server")?.hosts ?? [];
	if (host?.kind !== "reloaded") return { changed: [], restarted: 0 };
	const { plugins, objects } = host.report;
	const count = objects.filter(({ object, kind }) => kind === "restarted" && object.startsWith(`${type}(`)).length;
	return { changed: plugins.changed, restarted: count };
}
