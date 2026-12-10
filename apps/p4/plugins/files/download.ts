// The download route (`GET /x/pi.files/download/<workspace>/<machine>/<path…>`, `downloadPath`) and the page route
// (`GET /x/pi.files/page/…`, `pagePath`): a file's bytes, with ranges, for the person the request is signed in as (a
// bearer token, or the URL `Files.download` or `Files.page` answers, which signs in for that address only: once, or
// every request within an hour or a day). Each starts as every transfer does (`transfer.ts`: Files held as that
// person, 403 when refused), places the path as every member does, opens the file without following its last
// component, and reads it piece by piece as the browser pulls. Use withdrawn while it runs ends the hold and cuts the
// reads; the request's end (a disconnect included) closes the file and releases the hold.
// A download is an attachment: a navigation to it saves it. Media is typed by its name (`file-type.ts`: pictures,
// sounds, videos, all inert), so an `audio` or `video` element plays it in every browser; every other file is
// `application/octet-stream`. A page is an HTML file (404 for any other) shown inline in a frame of the page's own
// origin, under a CSP of its own (`PAGE_CSP`), sandboxed: an origin of its own, no scripts.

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
import { Http, type HttpRequest, type HttpResponse, Things } from "@earendil-works/p4/v1/server";
import { MachineConnections, type MachineKeep } from "@earendil-works/p4/v1/server/environments";
import { DOWNLOAD_PATH, PAGE_PATH } from "./contract.ts";
import { isPage, mediaOf } from "./file-type.ts";
import { must, placed } from "./places.ts";
import { filesPlugin } from "./plugin.ts";
import { onEnd, startTransfer } from "./transfer.ts";

/** Serves the download route and the page route on `host`. */
export function serveDownload(host: FacetHost<P4Principal>): void {
	contribute(host, filesPlugin.id("download"), (self) => {
		const things = self.get(Things, {});
		const keep = self.registry(MachineConnections);
		self.contribute(Http, {
			routes: {
				[`GET ${DOWNLOAD_PATH}/:workspace/:machine/*`]: {
					handler: (request, ctx) => download(request, "download", things, keep.value, ctx),
				},
				[`GET ${PAGE_PATH}/:workspace/:machine/*`]: {
					handler: (request, ctx) => download(request, "page", things, keep.value, ctx),
				},
			},
		});
	});
}

/** How a route serves a file: saved (`download`), or shown in a frame as a static page (`page`). */
type Served = "download" | "page";

/**
 * A page's own CSP (the route's replaces the page's): its inline styles and `data:` pictures and fonts, nothing loaded
 * from anywhere, framed only by the page's own origin; Chord's inline answer adds `sandbox` (no scripts, forms or
 * popups, an origin of its own).
 */
const PAGE_CSP =
	"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

/** What a page's answer adds: its CSP, and framing by the page's own origin (the default `DENY` replaced). */
const PAGE_HEADERS = { "Content-Security-Policy": PAGE_CSP, "X-Frame-Options": "SAMEORIGIN" } as const;

/**
 * The answer to `request` on the route serving as `served`: the file's bytes, 400 for a malformed address, 403 when
 * Files refuses, 404 for a page that isn't HTML.
 */
async function download(
	request: HttpRequest,
	served: Served,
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
		if (served === "page" && !isPage(name)) return { kind: "error", status: 404 };
		const read = async (offset: number, length: number, readCtx: Ctx) =>
			must(await reader.read(offset, length, withAbortSignal(lost, readCtx)));
		if (served === "page")
			return {
				kind: "bytes",
				mime: "text/html",
				size,
				ranges: true,
				download: name,
				inline: true,
				read,
				headers: PAGE_HEADERS,
			};
		return {
			kind: "bytes",
			mime: mediaOf(name)?.type ?? "application/octet-stream",
			size,
			ranges: true,
			download: name,
			read,
		};
	} catch (error) {
		close?.();
		release();
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		throw error;
	}
}
