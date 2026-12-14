// The HTML pages plugin on the server: the HTML pages' store (`store.ts`), the kind (`thingServer`), and the page
// route (`GET /x/pi.html-pages/frame/<workspace>/<page>/<version>`, `framePath`) that serves a version into its
// sandboxed frame. The things layer makes, links, admits and deletes pages; this file says what a page is for one
// caller: its newest version, its newest version's errors, a version read whole, a frame's one-time address, and the
// writes. A make's first version is written before the commit that makes the page (`making`); its versions go when the
// thing goes (`deleted`). The route holds the page as the person its address signs in (admission applies: 403 without
// Read) and answers the version's HTML with the bridge in front (`frame.ts`) under the page's own CSP, framed by the
// Pi's page and the Radius shell around it (`request.framer`); the Pi's page may frame it (`frame-src 'self'`).
import {
	type Ctx,
	checkValue,
	contribute,
	defineFacet,
	type FacetHost,
	forbidden,
	isChordError,
	NO_TIME,
	type P4Principal,
	type Reference,
	type Self,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { Http, type HttpRequest, type HttpResponse, thingServer } from "@earendil-works/p4/v1/server";
import { SignIns } from "@earendil-works/p4/v1/server/sign-in";
import { HtmlPagesKind, type PageErrors, PageId, type PageReport, type PageVersionRow } from "./contract.ts";
import { framedPage, frameHeaders } from "./frame.ts";
import { messages } from "./messages.ts";
import { FRAME_PATH, framePath } from "./own.ts";
import { htmlPagesPlugin } from "./plugin.ts";
import { HtmlPagesStore, serveStore } from "./store.ts";

/** What the Pi's page CSP needs: a frame of the page route, which is the Pi's own origin (sandboxed by its own CSP). */
const FRAME_SOURCES: Readonly<Record<string, readonly string[]>> = { "frame-src": ["'self'"] };

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, HtmlPagesKind, {
		implement: ({ thing, workspace, caller, granted, self }) => {
			const store = self.get(HtmlPagesStore, {});
			const newest = newestOf(self, store, thing);
			return {
				newest: () => newest,
				errors: () => errorsOf(self, store, thing, newest),
				readVersion: ({ version }, ctx) =>
					store.read({ page: thing, ...(version === undefined ? {} : { version }) }, ctx),
				frame: async ({ version }, ctx) => {
					const read = await store.read({ page: thing, ...(version === undefined ? {} : { version }) }, ctx);
					const path = framePath(workspace, thing, read.version);
					// Asked at the call: framing is a person's, and a kind's object starts without the sign-in plugin.
					return {
						version: read.version,
						url: await signedUrl(await ctx.get(SignIns, {}), ctx.principal, path, ctx),
					};
				},
				// Who reports goes with it: anyone who may read can send any text, so the agent reads who sent it.
				report: ({ version, errors }, ctx) =>
					store.report(
						{
							page: thing,
							version,
							errors,
							by: caller,
							name: nameOf(ctx.principal),
							writes: granted.has("write"),
						},
						ctx,
					),
				writeVersion: ({ html }, ctx) => store.write({ page: thing, html }, ctx),
				edit: ({ edits }, ctx) => store.edit({ page: thing, edits }, ctx),
			};
		},
		/** A new page: its first version, before the commit that makes the thing. */
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(HtmlPagesStore, {})).write({ page: thing, html: input.html }, ctx);
		},
		/** Its versions and errors go with it. The things layer may run this again; `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(HtmlPagesStore, {})).clear({ page: thing }, ctx);
		},
		// Holders built against version 1 (a page or worker not reloaded yet) keep working: they read errors as texts
		// with their times, and their reports, plain texts, count as uncaught errors. `frame` and Source are version 2's.
		accepts: {
			1: {
				state: {
					errors: ({ version, errors }) => ({ version, errors: errors.map(({ text, at }) => ({ text, at })) }),
				},
				methods: {
					report: {
						args: ({ version, errors }) => ({ version, errors: errors.map(uncaught) }),
						result: () => null,
					},
				},
			},
		},
	});
	serveFrames(host);
});

/**
 * No version: what `newest` shows for a page whose versions are gone (its `deleted` ran); a make writes the first
 * before the page exists.
 */
const NO_VERSION: PageVersionRow = { version: 1, writtenAt: NO_TIME };

/** The page's newest version: the key's last row. */
function newestOf(
	self: Self<P4Principal>,
	store: Reference<typeof HtmlPagesStore>,
	page: PageId,
): Watchable<PageVersionRow> {
	const rows = self.liveQuery(store.versions.ofPage, { page }, { first: 1 });
	return self.derive([rows], ([{ rows }]) => rows[0] ?? NO_VERSION);
}

/** What the newest version reported: its stored row while it is the newest's, else none for the newest. */
function errorsOf(
	self: Self<P4Principal>,
	store: Reference<typeof HtmlPagesStore>,
	page: PageId,
	newest: Watchable<PageVersionRow>,
): Watchable<PageErrors> {
	const rows = self.liveQuery(store.errors.ofPage, { page }, { first: 1 });
	return self.derive([rows, newest], ([{ rows }, { version }]) => {
		const kept = rows[0];
		return kept !== undefined && kept.version === version ? kept : { version, errors: [] };
	});
}

/** A version 1 report's text, as version 2 takes it: an uncaught error (version 1 told no kinds apart). */
function uncaught(text: string): PageReport {
	return { kind: "uncaught", text };
}

/** A person's name as their sign-in says it now, `""` for anyone else (an agent, the server). */
function nameOf(principal: P4Principal | undefined): string {
	return principal?.kind === "person" ? principal.name : "";
}

/**
 * Address `path` signed in as `principal`'s sign-in for one request (a frame loads it once; a view asks again for each
 * load), refused for a caller signed in otherwise (an agent, a bearer token): a link carries no bearer token.
 */
async function signedUrl(
	signIns: Reference<typeof SignIns>,
	principal: P4Principal | undefined,
	path: string,
	ctx: Ctx<P4Principal>,
): Promise<string> {
	if (principal?.kind !== "person" || principal.signIn === undefined) {
		throw forbidden("html-pages: framing a page needs a person's sign-in", { message: messages.message("noSignIn") });
	}
	return (await signIns.urlToken({ signIn: principal.signIn, path }, ctx)).url;
}

/** Serves the page route on `host`, and lets the Pi's page frame it. */
function serveFrames(host: FacetHost<P4Principal>): void {
	contribute(host, htmlPagesPlugin.id("frames"), (self) => {
		self.contribute(Http, {
			csp: FRAME_SOURCES,
			routes: {
				[`GET ${FRAME_PATH}/:workspace/:page/:version`]: { handler: (request, ctx) => framed(request, ctx) },
			},
		});
	});
}

/**
 * The answer to `request` on the page route: the version's HTML framed, 400 for a malformed address, 403 when the
 * person may not read the page, 404 for a version it doesn't have.
 */
async function framed(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const { workspace: asked, page: named, version: number } = request.params;
	const version = Number(number);
	// The address is the trust boundary: each part checked against its schema.
	if (checkValue(WorkspaceId, asked) !== undefined || checkValue(PageId, named) !== undefined) {
		return { kind: "error", status: 400 };
	}
	if (!Number.isSafeInteger(version) || version < 1) return { kind: "error", status: 400 };
	let page: Reference<typeof HtmlPagesKind.contract>;
	try {
		// Checked against their schemas just above.
		page = await ctx.get(HtmlPagesKind.contract, { workspace: asked as WorkspaceId, thing: named as PageId });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		throw error;
	}
	try {
		// Read lets a person in: its `frame` is the person's way to a version. The HTML comes from the store, as Read
		// gives no person the HTML itself (Source is agents').
		if (page.frame === undefined) return { kind: "error", status: 403 };
		const read = await (await ctx.get(HtmlPagesStore, {})).read({ page: named as PageId, version }, ctx);
		return { kind: "html", body: framedPage(read.html), headers: frameHeaders(request.framer) };
	} catch (error) {
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		throw error;
	} finally {
		page.release();
	}
}
