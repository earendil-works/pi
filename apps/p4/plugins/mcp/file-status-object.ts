// `McpFileStatus` served on the session's worker (`file-status.ts`), admitted from the caller's answer on the session's
// agent thing (`admitBySessionAccess`), and behind it one local object (`FollowedFileStatus`) that follows the file
// servers once, however many people hold the status (Chord makes one `McpFileStatus` per principal). It shows each
// place the file servers keep (`FileServers.places`) with its servers' status and tools, and the nearest MCP files
// thing the agents hold (the last of its slot in `HeldThings`, the one the part takes the switches from), anew at every
// change the servers tell (a place opened, read or closed, a server's status or listing) and every change of what the
// agents hold. `reading` until the servers knew the conversations' locations once. No linger: a follower left after its
// last holder would keep the worker from its idle stop.

import { type FacetHost, type P4Principal, untilAborted } from "@earendil-works/p4/v1";
import { admitBySessionAccess } from "@earendil-works/p4/v1/worker";
import { HeldThings, type Holding } from "@earendil-works/p4/v1/worker/harness";
import type { FileServers, PlaceState as ServersPlaceState } from "./file-servers.ts";
import { FileStatus, McpFileStatus, type PlaceStatus } from "./file-status.ts";
import { type McpFilesId, McpFilesKind } from "./files-kind.ts";
import { mcpPlugin } from "./plugin.ts";

/** The session's file servers' status, followed once for every holder of `McpFileStatus`. */
export const FollowedFileStatus = mcpPlugin.local("followed-file-status", {
	version: 1,
	params: {},
	members: { status: FileStatus },
});

/** Serves `McpFileStatus` on `host` and the one follow behind it, over `files` (the parts' too). */
export function serveFileStatus(host: FacetHost<P4Principal>, files: FileServers): void {
	host.serve(FollowedFileStatus, (_params, self) => {
		const shown = self.writable<FileStatus>(READING);
		const held = self.registry(HeldThings);
		self.onLive(async (ctx) => {
			const show = () => {
				if (files.known) shown.set(statusOf(files, held.value));
			};
			const stop = files.onStatus(show);
			const holding = await held.watch(ctx);
			try {
				holding.start(async () => show());
				show();
				await untilAborted(ctx);
			} finally {
				stop();
				await holding.stop();
			}
		});
		// A writable is a native value: the member is its JSON derive.
		return { status: self.derive([shown], ([status]) => status) };
	});
	host.serve(
		McpFileStatus,
		(_params, _principal, _admitted, self) => {
			const followed = self.get(FollowedFileStatus, {});
			return { status: () => followed.status };
		},
		{ admit: admitBySessionAccess(McpFileStatus) },
	);
}

/** Before the servers knew the locations. */
const READING: FileStatus = { kind: "reading" };

/** The status of `files` now, with the nearest MCP files thing `holding` holds. */
function statusOf(files: FileServers, holding: Holding | undefined | null): FileStatus {
	// The kind's slot holds only things of the kind (the harness gives the part this very list).
	const nearest = holding?.things.get(McpFilesKind.name)?.at(-1)?.thing as McpFilesId | undefined;
	return {
		kind: "known",
		thing: nearest ?? null,
		places: files.places().map(
			({ location, state, runs }): PlaceStatus => ({
				machine: location.machine,
				folder: location.folder,
				state: stateOf(state),
				servers: runs.map((run) => ({
					name: run.server.name,
					status: run.status,
					tools: (run.listing?.tools ?? []).map(({ name, title, description }) => ({ name, title, description })),
				})),
			}),
		),
	};
}

/** A place's state as the contract carries it (a file's problem of the whole file has no server: `null`). */
function stateOf(state: ServersPlaceState): PlaceStatus["state"] {
	if (state.kind !== "read") return state;
	return {
		kind: "read",
		files: state.files.map((file) => ({
			...file,
			problems: file.problems.map(({ server, reason }) => ({ server: server ?? null, reason })),
		})),
	};
}
