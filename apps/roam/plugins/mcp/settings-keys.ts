// The Settings servers on a session's path, on the server (`McpSettingsServers`, for the session's own worker): their
// keys followed through Chord, never read again as a whole: the things layer's list of MCP server things at the session
// (as server code sees it, those disabled there left out) and a watch of each listed server's stored document (its
// address and alias). A server thing is reached from Pi's server, This device, so its loopback address is keyed with
// This device's id. The keys publish once every listed server's document has answered; until then they are `null`,
// and a failure before that leaves them so (the worker starts no server by URL meanwhile).

import {
	type Context,
	type FacetHost,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	ThingsList,
	untilAborted,
	type Watchable,
	type WorkspaceId,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { mcpNamespace, OneThing } from "@earendil-works/pi-roam/v1/server";
import { type McpServerId, type McpServerKey, McpServerKind } from "./contract.ts";
import { ownWorker, serverKey } from "./own.ts";
import { McpSettingsServers } from "./settings-servers.ts";
import { McpStore, type StoredServer } from "./store.ts";

/** Serves `McpSettingsServers` on `host`. */
export function serveSettingsKeys(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		McpSettingsServers,
		({ session }, _principal, _admitted, self) => {
			// A session's workspace has its session's id.
			const workspace = session as string as WorkspaceId;
			const keys = self.writable<McpServerKey[] | null>(null);
			const sources: Sources = {
				listed: self.get(ThingsList, { workspace, kind: McpServerKind.name, from: "" }),
				servers: self.get(McpStore, {}),
				device: self.get(OneThing, { kind: ThisDevice.name }).thing,
			};
			self.onLive((ctx) => followKeys(sources, keys, ctx));
			return { keys: self.derive([keys], ([value]) => value) };
		},
		{ admit: ownWorker },
	);
}

/** What the keys are read from: the server things' list at the session, their stored data, This device's id. */
type Sources = {
	readonly listed: Reference<typeof ThingsList>;
	readonly servers: Reference<typeof McpStore>;
	readonly device: Watchable<string>;
};

/** A listed server's document as followed: its watch while it has one (`undefined`: none stored). */
type Followed = { readonly watch: Awaited<ReturnType<Watchable<StoredServer>["watch"]>> | undefined };

/**
 * Keeps `keys` the listed servers' keys until `context` ends: a server listed is followed (its document watched), one no
 * longer listed let go; the keys are made again from what is held at each change of the list, a document or This
 * device's id, so a change costs one pass over the listed rows and no read.
 */
async function followKeys(
	{ listed, servers, device }: Sources,
	keys: Writable<McpServerKey[] | null>,
	context: Context,
): Promise<void> {
	const list = await listed.list.watch(context);
	const deviceWatch = await device.watch(context);
	const followed = new Map<McpServerId, Followed>();
	/** The keys of the listed servers now (disabled ones left out); nothing once `context` ended (the object withdrawn). */
	const publish = () => {
		if (context.abortSignal?.aborted === true) return;
		const made: McpServerKey[] = [];
		for (const row of list.value.rows) {
			const server = idOf(McpServerKind, row);
			if (server === undefined || row.hidden) continue;
			const transport = followed.get(server)?.watch?.value.transport;
			if (transport?.kind !== "http") continue;
			// This device's thing (`OneThing` of its kind): the machine a server thing is reached from.
			const machine = deviceWatch.value as MachineId;
			const alias = followed.get(server)?.watch?.value.alias || row.name;
			made.push(serverKey(mcpNamespace(alias), transport.url, machine));
		}
		keys.set(made);
	};
	/** Follows the servers listed now, lets go of the others, then publishes. One at a time; a failed one stops no later one. */
	let syncing: Promise<void> = Promise.resolve();
	const sync = () => {
		const run = async () => {
			const now = new Set<McpServerId>();
			for (const row of list.value.rows) {
				const server = idOf(McpServerKind, row);
				if (server !== undefined) now.add(server);
			}
			for (const [server, { watch }] of followed) {
				if (now.has(server)) continue;
				followed.delete(server);
				await watch?.stop();
			}
			for (const server of now) {
				if (followed.has(server) || context.abortSignal?.aborted === true) continue;
				const watch = await servers.servers.watch(server, context);
				watch?.start(async () => publish());
				followed.set(server, { watch });
			}
			publish();
		};
		syncing = syncing.then(run, run);
		return syncing;
	};
	try {
		list.start(async () => sync());
		deviceWatch.start(async () => publish());
		await sync();
		await untilAborted(context);
	} finally {
		// A follow under way ends first, so no watch it makes outlives the stop below.
		await syncing.catch(() => undefined);
		await Promise.all([list.stop(), deviceWatch.stop(), ...[...followed.values()].map(({ watch }) => watch?.stop())]);
		followed.clear();
	}
}
