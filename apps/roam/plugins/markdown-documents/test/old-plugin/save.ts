// The Markdown documents plugin's version before the live text, kept as it shipped: old-store.test.ts makes its old
// documents with it. This file below is that version's, unchanged.
//
// The save route (`PUT /x/pi.markdown-documents/save/<workspace>/<document>/<base>`): a person's page writes a whole
// version through it, the Markdown as the request's body. A version is up to 2 MiB, past the 1 MiB one message carries
// over the page's link, so the page saves through a route, as Files' uploads do: `DocumentKind.saveUrl` answers a
// one-time address for the base, signed in as the person, and the route writes as them (`writeVersion` on the document
// held as the person: admission and its Write apply). The base is in the path, so an address is good for that one.
//
// Answers `{ version }`; a refusal (a newer version came, too large, no such version) with 409 and the refusal's
// details (its words for people, which the page shows); 403 without Write (also Write withdrawn while the body comes or
// the version is written: nothing is written), 400 for a malformed address or a body that is no UTF-8, 413 past the
// size.

import {
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { abortWhenLost, Http, type HttpRequest, type HttpResponse } from "@earendil-works/pi-roam/v1/server";
import { DOCUMENT_BYTES_MAX, DocumentId, DocumentKind } from "./contract.ts";
import { markdownDocumentsPlugin } from "./plugin.ts";

/** The save route's path: below it, the document's workspace, its id and the base. */
const SAVE_PATH = markdownDocumentsPlugin.route("save");

/** The save route's address of `document`, seen from `workspace`, writing from `base`. */
export function savePath(workspace: WorkspaceId, document: DocumentId, base: number): string {
	return `${SAVE_PATH}/${encodeURIComponent(workspace)}/${encodeURIComponent(document)}/${base}`;
}

/** Serves the save route on `host`. */
export function serveSave(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, markdownDocumentsPlugin.id("save"), (self) => {
		self.contribute(Http, {
			routes: {
				[`PUT ${SAVE_PATH}/:workspace/:document/:base`]: { handler: (request, ctx) => saved(request, ctx) },
			},
		});
	});
}

/** The answer to a save `request` (see the file's head). */
async function saved(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const { workspace: asked, document: named, base: number } = request.params;
	const base = Number(number);
	// The address is the trust boundary: each part checked against its schema.
	if (checkValue(WorkspaceId, asked) !== undefined || checkValue(DocumentId, named) !== undefined) {
		return { kind: "error", status: 400 };
	}
	if (!Number.isSafeInteger(base) || base < 1) return { kind: "error", status: 400 };
	let document: Reference<typeof DocumentKind.contract>;
	try {
		// Checked against their schemas just above.
		document = await ctx.get(DocumentKind.contract, { workspace: asked as WorkspaceId, thing: named as DocumentId });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		throw error;
	}
	// Write withdrawn while the body comes or the version is written stops the save: nothing is written.
	const lost = new AbortController();
	try {
		const write = document.writeVersion;
		if (write === undefined) return { kind: "error", status: 403 };
		abortWhenLost(document, "writeVersion", lost, ctx);
		const markdown = await bodyText(request, lost.signal);
		if (markdown === undefined) return { kind: "error", status: 400 };
		return { kind: "json", value: { version: await write({ markdown, base }, withAbortSignal(lost.signal, ctx)) } };
	} catch (error) {
		if (lost.signal.aborted || (isChordError(error) && error.code === "forbidden")) {
			return { kind: "error", status: 403 };
		}
		if (isChordError(error) && error.code === "invalid") {
			return { kind: "json", status: 409, value: { details: error.details ?? null } };
		}
		throw error;
	} finally {
		lost.abort();
		document.release();
	}
}

/**
 * The request's body as text, at most `DOCUMENT_BYTES_MAX` bytes (413 past it); `undefined` for no UTF-8. Stops with
 * `lost`'s reason once it aborts, between chunks.
 */
async function bodyText(request: HttpRequest, lost: AbortSignal): Promise<string | undefined> {
	const chunks: Uint8Array[] = [];
	for await (const chunk of request.body(DOCUMENT_BYTES_MAX)) {
		lost.throwIfAborted();
		chunks.push(chunk);
	}
	try {
		// A leading U+FEFF is the Markdown's own (the store keeps it from every other write), never a mark to drop.
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
	} catch {
		return undefined;
	}
}
