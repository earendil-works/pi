// The download route (`GET /x/pi.files/download/<workspace>/<machine>/<path…>`, `downloadPath`) and the page route
// (`GET /x/pi.files/page/…`, `pagePath`): a file's bytes, with ranges, for the person the request is signed in as (a
// bearer token, or the URL `Files.download` or `Files.page` answers, which signs in for that address only: once, or
// every request within an hour or a day). Each starts as every transfer does (`transfer.ts`: Files held as that
// person, 403 when refused), places the path as every member does (for Read only in the reach's folders, 403
// elsewhere), opens the file without following its last
// component, and reads it piece by piece as the browser pulls. Use withdrawn while it runs ends the hold and cuts the
// reads; the request's end (a disconnect included) closes the file and releases the hold.
// A download is an attachment: a navigation to it saves it, never shows it on Pi's origin (and every answer says
// `nosniff`), so whatever its type nothing in it runs there. It is typed by its name (`FileTypes`: the extensions the
// files plugin knows and any plugin's), so an `audio` or `video` element plays it in every browser; a name no type
// names is `application/octet-stream`. A page is an HTML file (404 for any other) shown inline in a frame of the page's own
// origin, under a CSP of its own (`PAGE_CSP`), sandboxed: an origin of its own, no scripts.

import {
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	type FacetHost,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	type TableItem,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineKeep } from "@earendil-works/pi-roam/v1/server/environments";
import { reachablePath } from "./contract.server.ts";
import { type FileType, FileTypes } from "./contract.ts";
import { isPage, typeIn } from "./file-type.ts";
import { DOWNLOAD_PATH, PAGE_PATH } from "./own.ts";
import { must } from "./places.ts";
import { filesPlugin } from "./plugin.ts";
import { onEnd, startTransfer } from "./transfer.ts";

/** Serves the download route and the page route on `host`. */
export function serveDownload(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, filesPlugin.id("download"), (self) => {
		const things = self.get(Things, {});
		const keep = self.registry(MachineConnections);
		const types = self.registry(FileTypes);
		self.contribute(Http, {
			routes: {
				[`GET ${DOWNLOAD_PATH}/:workspace/:machine/*`]: {
					handler: (request, ctx) =>
						download(request, { kind: "download", types: types.value }, things, keep.value, ctx),
				},
				[`GET ${PAGE_PATH}/:workspace/:machine/*`]: {
					handler: (request, ctx) => download(request, PAGE, things, keep.value, ctx),
				},
			},
		});
	});
}

/**
 * How a route serves a file: saved (`download`), typed by `types` (`FileTypes`' value), or shown in a frame as a static
 * page (`page`).
 */
type Served =
	| { readonly kind: "download"; readonly types: ReadonlyMap<string, TableItem<FileType>> | undefined }
	| { readonly kind: "page" };

const PAGE: Served = { kind: "page" };

/**
 * A page's own CSP (the route's replaces the page's): its inline styles and `data:` pictures and fonts, nothing loaded
 * from anywhere; Chord's inline answer adds `sandbox` (no scripts, forms or popups, an origin of its own). Who may frame
 * it is `pageHeaders`'.
 */
const PAGE_CSP =
	"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

/**
 * What a page's answer to `request` adds: its CSP, framed by the page's own origin and by the request's framer (the
 * Radius shell around the page: `frame-ancestors` is checked against every ancestor, so without it the shell's page
 * can't show the frame). With a framer, `frame-ancestors` alone speaks (`X-Frame-Options` names no origin); without
 * one, `SAMEORIGIN` replaces Chord's default `DENY`.
 */
function pageHeaders(request: HttpRequest): Readonly<Record<string, string>> {
	if (request.framer === undefined) {
		return { "Content-Security-Policy": `${PAGE_CSP}; frame-ancestors 'self'`, "X-Frame-Options": "SAMEORIGIN" };
	}
	return { "Content-Security-Policy": `${PAGE_CSP}; frame-ancestors 'self' ${request.framer}` };
}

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
	const { at, workspace, access, path, lost, working, release } = started.transfer;
	// What the request opened, closed once at its end, or at once when it fails before it answers.
	let close: (() => void) | undefined;
	try {
		const reader = must(
			await at.env.openBinaryReader(
				await reachablePath(at, access, workspace, path, working),
				{ noFollow: true },
				working,
			),
		);
		// The close runs past the request's scope.
		close = () => void reader.close(BACKGROUND_CONTEXT);
		const { name, size } = must(await reader.info(working));
		const opened = close;
		onEnd(ctx, () => {
			opened();
			release();
		});
		if (served.kind === "page" && !isPage(name)) return { kind: "error", status: 404 };
		const read = async (offset: number, length: number, readCtx: Ctx) =>
			must(await reader.read(offset, length, withAbortSignal(lost, readCtx)));
		if (served.kind === "page")
			return {
				kind: "bytes",
				mime: "text/html",
				size,
				ranges: true,
				download: name,
				inline: true,
				read,
				headers: pageHeaders(request),
			};
		return {
			kind: "bytes",
			mime: typeIn(served.types, name) ?? "application/octet-stream",
			size,
			ranges: true,
			download: name,
			read,
		};
	} catch (error) {
		close?.();
		release();
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		throw error;
	}
}
