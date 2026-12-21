// The secrets plugin's tests' server: a vault world (`test/vault-world.ts`) with the secrets plugin and the facets a test
// adds; with what its cases set up there: a thing in Pi to keep secrets for, a session's workspace, and a restart on the
// same store and vault.

import {
	BACKGROUND_CONTEXT as context,
	type Host,
	type PiRoamPrincipal,
	type PluginFacet,
	type SessionId,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { Board, TestArea } from "../../../test/things/kinds.ts";
import type { World } from "../../../test/things/world.ts";
import { vaultRoot, vaultWorld } from "../../../test/vault-world.ts";
import secretsFacet from "../server.ts";

/** The secrets plugin and the things plugin on a test host, with what the cases set up there. */
export type SecretsServer = {
	readonly w: World;
	readonly host: Host<PiRoamPrincipal>;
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
export async function secretsServer(
	more: readonly PluginFacet<PiRoamPrincipal>[] = [],
	facet = secretsFacet,
): Promise<SecretsServer> {
	return start(await vaultRoot("pi-roam-secrets"), [{ name: "pi.secrets", facet }, ...more]);
}

async function start(root: string, facets: readonly PluginFacet<PiRoamPrincipal>[]): Promise<SecretsServer> {
	const { w, stop, close } = await vaultWorld(root, facets);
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
			await stop();
			return start(root, facets);
		},
		close,
	};
}
