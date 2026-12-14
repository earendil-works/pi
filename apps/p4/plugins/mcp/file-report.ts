// The file servers' report on a session's worker (`file-status.ts`): an object of its own holds the session's
// `McpFileReport` on the server for the worker's whole life (that hold is how the server knows the worker runs; a hold
// the worker makes is no reference to the worker, so it never keeps it up) and sends it each place the file servers
// keep (`FileServers.places`) with its servers' status and tools, and the nearest MCP files thing the agents hold (the
// last of its slot in `HeldThings`, the one the part takes the switches from): `reading` as soon as the server answers
// (a new worker's report is missing there), so a new worker shows as running, then anew at every change the servers
// tell (a place opened, read or closed, a server's status or listing) and every change of what the agents hold, and
// again whenever the server says its report is `missing` (lost to a reload of the plugin there). One report at a time:
// changes made meanwhile send the newest status once more.

import {
	type Context,
	contribute,
	type FacetHost,
	type P4Principal,
	reportError,
	untilAborted,
} from "@earendil-works/p4/v1";
import { WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { HeldThings, type Holding } from "@earendil-works/p4/v1/worker/harness";
import type { FileServers, PlaceState as ServersPlaceState } from "./file-servers.ts";
import { type FileStatus, McpFileReport, type PlaceStatus } from "./file-status.ts";
import { type McpFilesId, McpFilesKind } from "./files-kind.ts";
import { mcpPlugin } from "./plugin.ts";

/** Reports the status of `files` (the parts' too) to the session's `McpFileReport` from an object on `host`. */
export function serveFileReport(host: FacetHost<P4Principal>, files: FileServers): void {
	contribute(host, mcpPlugin.id("file-report"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const held = self.registry(HeldThings);
		const sink = self.get(McpFileReport, { session: runtime.value.session });
		self.onLive(async (ctx) => {
			// Nothing is sent before the server answers: a new worker's report is `missing` there at first.
			const missing = await sink.missing.watch(ctx);
			const holding = await held.watch(ctx);
			const send = latestOnly(
				() => sink.report({ status: files.known ? statusOf(files, held.value) : READING }, ctx),
				ctx,
			);
			const stop = files.onStatus(send);
			try {
				holding.start(async () => send());
				missing.start(async (call) => {
					if (call.kind === "value" && call.value) send();
				});
				if (missing.value) send();
				await untilAborted(ctx);
			} finally {
				stop();
				await Promise.all([holding.stop(), missing.stop()]);
			}
		});
	});
}

/**
 * A trigger running `report` one call at a time: a trigger while a call runs runs it once more after it, however many
 * came. A failure is reported, unless `context` ended.
 */
function latestOnly(report: () => Promise<unknown>, context: Context): () => void {
	let sending = false;
	let again = false;
	const run = async () => {
		sending = true;
		try {
			do {
				again = false;
				await report();
			} while (again);
		} catch (error) {
			if (context.abortSignal?.aborted !== true) reportError("mcp: the file servers' report failed", error, context);
		} finally {
			sending = false;
		}
	};
	return () => {
		if (sending) again = true;
		else void run();
	};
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
