// The secrets plugin's tests' server: the things plugin's test host (`world`, its store a file in a data directory of
// its own) with the secrets plugin and the base's runtime as far as they read it (the machine, the data directory the
// file vault keeps its key beside), and the facets a test adds; with what its cases set up there: a thing in Pi to keep
// secrets for, a session's workspace, and a restart on the same store and vault.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Host,
	type P4Principal,
	type PluginFacet,
	type SessionId,
	sessionOf,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { FileVaultKind } from "@earendil-works/p4/v1/secrets";
import { OneThing, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids, type TestThings, thingsStore } from "@earendil-works/p4/v1/testing";
import { Board, TestArea } from "../../../test/things/kinds.ts";
import { type World, world } from "../../../test/things/world.ts";
import { within } from "../../../test/until.ts";
import secretsFacet from "../server.ts";

/** Who sets things up in the tests. */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/** The secrets plugin and the things plugin on a test host, with what the cases set up there. */
export type SecretsServer = {
	readonly w: World;
	readonly host: Host<P4Principal>;
	readonly things: TestThings;
	/** Pi's workspace, the root. */
	readonly pi: WorkspaceId;
	/** A session's workspace named `name` under Pi, its session's agents put in (its id is the session's). */
	workspace(name: string): Promise<SessionId>;
	/** An ordinary thing in Pi to keep secrets for. */
	thing(): Promise<ThingId>;
	/** Opens the same store and file vault on a fresh host. */
	restart(): Promise<SecretsServer>;
	close(): Promise<void>;
};

/** Starts the secrets plugin's server facet on the things plugin's test host, beside `more`. */
export async function secretsServer(more: readonly PluginFacet<P4Principal>[] = []): Promise<SecretsServer> {
	return start(await mkdtemp(join(tmpdir(), "p4-secrets-")), more);
}

async function start(root: string, more: readonly PluginFacet<P4Principal>[]): Promise<SecretsServer> {
	const dataDir = join(root, "data");
	let w: World | undefined;
	const close = async () => {
		try {
			await w?.close(context);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	};
	const facets: PluginFacet<P4Principal>[] = [
		{
			name: "pi.server",
			facet: defineFacet((host) =>
				host.serve(ServerRuntime, {
					// The things plugin reads the machine, Secrets the data directory.
					compose: () => ({ machine: { user: "ann", hostname: "test" }, dataDir }) as unknown as ServerRuntime,
				}),
			),
		},
		{ name: "pi.secrets", facet: secretsFacet },
		...more,
	];
	try {
		await mkdir(dataDir, { mode: 0o700, recursive: true });
		w = await world(context, facets, { at: join(dataDir, "store.sqlite") });
		const vault = await w.host.get(OneThing, { kind: FileVaultKind.name }, context);
		await until(vault.thing, (thing) => thing !== "", within("the secrets test's file vault", context));
		vault.release();
	} catch (error) {
		await close();
		throw error;
	}
	const { host } = w;
	const things = await thingsStore(host, context);
	const { pi } = things;
	return {
		w,
		host,
		things,
		pi,
		workspace: async (name) => {
			// A session's workspace has the session's id.
			const id = sessionOf(
				await things.makeWorkspace({ kind: TestArea.name, workspace: pi, name, input: {}, by: BY }, context),
			);
			await things.setRole(
				{ workspace: id, party: { kind: "agent", session: id }, role: "editor", source: BY, by: BY },
				context,
			);
			return id;
		},
		thing: () => things.make({ kind: Board.name, workspace: pi, name: "Secret Thing", input: {}, by: BY }, context),
		restart: async () => {
			await w.close(context);
			return start(root, more);
		},
		close,
	};
}
