// The download route (`GET /x/pi.files/download/<workspace>/<machine>/<path…>`, `downloadPath`): a file's bytes, with
// ranges, for the person the request is signed in as (a bearer token, or the URL `Files.download` answers, which signs
// in for that address only: once, or every request within an hour or a day). It starts as every transfer does
// (`transfer.ts`: Files held as that person, 403 when refused), places the path as every member does, opens the file
// without following its last component, and reads it piece by piece as the browser pulls. Use withdrawn while it runs
// ends the hold and cuts the reads; the request's end (a disconnect included) closes the file and releases the hold.
// Media is typed by its name (`file-type.ts`: pictures, sounds, videos, all inert), so an `audio` or `video` element
// plays it in every browser; every other file is `application/octet-stream`. Every answer is an attachment: a
// navigation to it saves it.

import {
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	type FacetHost,
	isChordError,
	type P4Principal,
	type Reference,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	Http,
	type HttpRequest,
	type HttpResponse,
	MachineConnections,
	type MachineKeep,
	Things,
} from "@earendil-works/p4/v1/server";
import { DOWNLOAD_PATH } from "./contract.ts";
import { mediaOf } from "./file-type.ts";
import { must, placed } from "./places.ts";
import { filesPlugin } from "./plugin.ts";
import { onEnd, startTransfer } from "./transfer.ts";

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

/** The answer to a download `request`: the file's bytes, 400 for a malformed address, 403 when Files refuses. */
async function download(
	request: HttpRequest,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	ctx: Ctx,
): Promise<HttpResponse> {
	const started = await startTransfer(request.params, things, keep, ctx);
	if (started.kind === "refused") return started.response;
	const { at, path, lost, working, release } = started.transfer;
	// What the request opened, closed once at its end, or at once when it fails before it answers.
	let close: (() => void) | undefined;
	try {
		const reader = must(await at.env.openBinaryReader(await placed(at, path, working), { noFollow: true }, working));
		// The close runs past the request's scope.
		close = () => void reader.close(BACKGROUND_CONTEXT);
		const { name, size } = must(await reader.info(working));
		const opened = close;
		onEnd(ctx, () => {
			opened();
			release();
		});
		return {
			kind: "bytes",
			mime: mediaOf(name)?.type ?? "application/octet-stream",
			size,
			ranges: true,
			download: name,
			read: async (offset, length, readCtx) =>
				must(await reader.read(offset, length, withAbortSignal(lost, readCtx))),
		};
	} catch (error) {
		close?.();
		release();
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		throw error;
	}
}
