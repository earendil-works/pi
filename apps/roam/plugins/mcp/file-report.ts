// The file servers' report on a session's worker: it holds the session's `McpFileReport` and reports to it.
// The hold lasts the worker's whole life: it is how the server knows the worker runs, and a hold the worker makes is no
// reference to the worker, so it never keeps it up. It reports `reading` as soon as the server answers, so a new worker
// shows as running, and again whenever the server says its report is `missing` (lost to a reload of the plugin there).
// One report at a time: changes made meanwhile send the newest status once more.

import {
	type Context,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	reportError,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HeldThings, type Holding } from "@earendil-works/pi-roam/v1/worker/harness";
import type { FileServer } from "./file-config.ts";
import { type FileServers, fileKey, type PlaceState as ServersPlaceState } from "./file-servers.ts";
import { type FileStatus, McpFileReport, type PlaceStatus } from "./file-status.ts";
import { type McpFilesId, McpFilesKind } from "./files-kind.ts";
import { mcpPlugin } from "./plugin.ts";

/** Reports the status of `files` (the parts' too) to the session's `McpFileReport` from an object on `host`. */
export function serveFileReport(host: FacetHost<PiRoamPrincipal>, files: FileServers): void {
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
					http: httpOf(run.server, location),
				})),
			}),
		),
	};
}

/** A server by URL's address and key at `location`; `null` for a program. */
function httpOf(server: FileServer, location: Location): PlaceStatus["servers"][number]["http"] {
	const key = fileKey(server, location);
	return server.transport.kind === "http" && key !== undefined ? { url: server.transport.url, key } : null;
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
		replaced: state.replaced,
	};
}
