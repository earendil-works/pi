// The download route (`GET /x/p4.files/download/<workspace>/<machine>/<path…>`, `downloadPath`): a file's bytes, with
// ranges, for the person the request is signed in as (a bearer token, or the single-use URL `Files.download` answers,
// which signs in for that address only). It holds `Files` as that person, so the machine rule admits (403 when it
// doesn't), places the path as every member does, opens the file without following its last component, and reads it
// piece by piece as the browser pulls. Use withdrawn while it runs ends the hold, and `abortWhenLost` cuts the reads;
// the request's end (a disconnect included) closes the file and releases the hold.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	isChordError,
	type MachineId,
	type P4Principal,
	type Reference,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	abortWhenLost,
	Http,
	type HttpRequest,
	type HttpResponse,
	MachineConnections,
	type MachineKeep,
	Things,
} from "@earendil-works/p4/v1/server";
import { DOWNLOAD_PATH, FilePath, Files, FilesMachine } from "./contract.ts";
import { must, placed, reached } from "./places.ts";
import { filesPlugin } from "./plugin.ts";

/** Serves the download route on `host`. */
export function serveDownload(host: FacetHost<P4Principal>): void {
	contribute(host, filesPlugin.id("download"), (self) => {
		const things = self.get(Things, {});
		const keep = self.registry(MachineConnections);
		self.contribute(Http, {
			routes: {
				[`GET ${DOWNLOAD_PATH}/:workspace/:machine/*`]: {
					handler: (request, ctx) => download(request, things, keep.value, ctx),
				},
			},
		});
	});
}

/** What a download asks for: its workspace, machine and path, as its address names them. */
type Asked = { readonly workspace: WorkspaceId; readonly machine: MachineId; readonly path: string };

/** The answer to a download `request`: the file's bytes, 400 for a malformed query, 403 when Files refuses. */
async function download(
	request: HttpRequest,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	ctx: Ctx,
): Promise<HttpResponse> {
	const asked = askedOf(request.params);
	if (asked === undefined) return { kind: "error", status: 400 };
	const { workspace, machine, path } = asked;
	let files: Reference<typeof Files>;
	try {
		files = await ctx.get(Files, { workspace, machine });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		throw error;
	}
	const ended = new AbortController();
	abortWhenLost(files, "read", ended, ctx);
	const reading = withAbortSignal(ended.signal, ctx);
	// What the request opened, closed once at its end, or at once when it fails before it answers.
	let opened: (() => void) | undefined;
	try {
		const at = await reached(things, keep, workspace, machine, reading);
		const reader = must(await at.env.openBinaryReader(await placed(at, path, reading), { noFollow: true }, reading));
		// The close runs past the request's scope.
		opened = () => void reader.close(BACKGROUND_CONTEXT);
		const { name, size } = must(await reader.info(reading));
		const close = opened;
		onEnd(ctx, () => {
			ended.abort();
			close();
			files.release();
		});
		return {
			kind: "bytes",
			mime: "application/octet-stream",
			size,
			ranges: true,
			download: name,
			read: async (offset, length, readCtx) =>
				must(await reader.read(offset, length, withAbortSignal(ended.signal, readCtx))),
		};
	} catch (error) {
		opened?.();
		files.release();
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		throw error;
	}
}

/** The address's workspace, machine and path, each checked against its schema (a trust boundary: the URL). */
function askedOf(params: Readonly<Record<string, string>>): Asked | undefined {
	const { workspace, machine, "*": names } = params;
	if (workspace === undefined || machine === undefined || names === undefined) return undefined;
	const path = `/${names}`;
	if (checkValue(WorkspaceId, workspace) !== undefined) return undefined;
	if (checkValue(FilesMachine, machine) !== undefined) return undefined;
	if (checkValue(FilePath, path) !== undefined) return undefined;
	// Each checked against its brand's schema just above.
	return { workspace: workspace as WorkspaceId, machine: machine as MachineId, path };
}

/** Calls `end` once when the request's scope (`context`) ends; at once when it ended already. */
function onEnd(context: Context, end: () => void): void {
	const signal = context.abortSignal;
	if (signal === undefined || signal.aborted) {
		end();
		return;
	}
	signal.addEventListener("abort", end, { once: true });
}
