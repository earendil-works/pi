// The HTML widgets plugin on the server: the kind and the widget route that serves a version into its sandboxed frame.
// The things layer makes, links, admits and deletes widgets. A make's first version is written before the commit that
// makes the widget (`making`); its versions go when the thing goes (`deleted`).
//
// The route holds the widget as the person its address signs in, so admission applies (403 without Read). It serves the
// HTML under the widget's own CSP, framed by the Pi's page and the Radius shell around it (`request.framer`).
import {
	type Ctx,
	callerKeyOf,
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
import {
	Gives,
	Http,
	type HttpRequest,
	type HttpResponse,
	ServerRuntime,
	thingServer,
	WorkspaceKindOf,
} from "@earendil-works/p4/v1/server";
import { SignIns } from "@earendil-works/p4/v1/server/sign-in";
import { type FrameRow, type VersionRow, type WidgetErrors, WidgetId, WidgetKind } from "./contract.ts";
import { framedPage, frameHeaders } from "./frame.ts";
import { OpenFrames, serveOpenFrames } from "./frames.ts";
import { messages } from "./messages.ts";
import { FRAME_PATH, framePath } from "./own.ts";
import { htmlWidgetsPlugin } from "./plugin.ts";
import { sent } from "./sends.ts";
import { serveStore, WidgetsStore } from "./store.ts";

/** What the Pi's page CSP needs: a frame of the widget route, which is the Pi's own origin (sandboxed by its own CSP). */
const FRAME_SOURCES: Readonly<Record<string, readonly string[]>> = { "frame-src": ["'self'"] };

export default defineFacet((host) => {
	serveStore(host);
	serveOpenFrames(host);
	thingServer(host, WidgetKind, {
		implement: ({ thing, workspace, caller, granted, self }) => {
			const store = self.get(WidgetsStore, {});
			const newest = newestOf(self, store, thing);
			const hub = self.get(OpenFrames, {});
			// What the caller gets where they see the widget (where it lives, its name) and that place's kind: for `send`.
			const given = self.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers;
			const place = self.get(WorkspaceKindOf, { workspace }).kind;
			const runtime = self.registry(ServerRuntime);
			return {
				newest: () => newest,
				frames: () => self.derive([hub.byWidget], ([by]) => by[thing] ?? NO_FRAMES),
				run: (args, ctx) => hub.run({ widget: thing, ...args }, ctx),
				send: (args, ctx) => sent({ host: runtime.value.host, workspace, widget: thing, given, place }, args, ctx),
				errors: () => errorsOf(self, store, thing, newest),
				readVersion: ({ version }, ctx) =>
					store.read({ widget: thing, ...(version === undefined ? {} : { version }) }, ctx),
				frame: async ({ version }, ctx) => {
					const read = await store.read({ widget: thing, ...(version === undefined ? {} : { version }) }, ctx);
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
							widget: thing,
							version,
							errors,
							by: caller,
							name: nameOf(ctx.principal),
							writes: granted.has("write"),
						},
						ctx,
					),
				writeVersion: ({ html }, ctx) => store.write({ widget: thing, html }, ctx),
				edit: ({ edits }, ctx) => store.edit({ widget: thing, edits }, ctx),
			};
		},
		/** A new widget: its first version, before the commit that makes the thing. */
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(WidgetsStore, {})).write({ widget: thing, html: input.html }, ctx);
		},
		/** Its versions and errors go with it. The things layer may run this again; `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(WidgetsStore, {})).clear({ widget: thing }, ctx);
		},
	});
	serveFrames(host);
});

const NO_FRAMES: FrameRow[] = [];

/**
 * No version: what `newest` shows for a widget whose versions are gone (its `deleted` ran); a make writes the first
 * before the widget exists.
 */
const NO_VERSION: VersionRow = { version: 1, writtenAt: NO_TIME };

/** The widget's newest version: the key's last row. */
function newestOf(
	self: Self<P4Principal>,
	store: Reference<typeof WidgetsStore>,
	widget: WidgetId,
): Watchable<VersionRow> {
	const rows = self.liveQuery(store.versions.ofWidget, { widget }, { first: 1 });
	return self.derive([rows], ([{ rows }]) => rows[0] ?? NO_VERSION);
}

/** What the newest version reported: its stored row while it is the newest's, else none for the newest. */
function errorsOf(
	self: Self<P4Principal>,
	store: Reference<typeof WidgetsStore>,
	widget: WidgetId,
	newest: Watchable<VersionRow>,
): Watchable<WidgetErrors> {
	const rows = self.liveQuery(store.errors.ofWidget, { widget }, { first: 1 });
	return self.derive([rows, newest], ([{ rows }, { version }]) => {
		const kept = rows[0];
		return kept !== undefined && kept.version === version ? kept : { version, errors: [] };
	});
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
		throw forbidden("html-widgets: framing a widget needs a person's sign-in", {
			message: messages.message("noSignIn"),
		});
	}
	return (await signIns.urlToken({ signIn: principal.signIn, path }, ctx)).url;
}

/** Serves the widget route on `host`, and lets the Pi's page frame it. */
function serveFrames(host: FacetHost<P4Principal>): void {
	contribute(host, htmlWidgetsPlugin.id("frames"), (self) => {
		self.contribute(Http, {
			csp: FRAME_SOURCES,
			routes: {
				[`GET ${FRAME_PATH}/:workspace/:widget/:version`]: { handler: (request, ctx) => framed(request, ctx) },
			},
		});
	});
}

/**
 * The answer to `request` on the widget route: the version's HTML framed, 400 for a malformed address, 403 when the
 * person may not read the widget, 404 for a version it doesn't have.
 */
async function framed(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const { workspace: asked, widget: named, version: number } = request.params;
	const version = Number(number);
	// The address is the trust boundary: each part checked against its schema.
	if (checkValue(WorkspaceId, asked) !== undefined || checkValue(WidgetId, named) !== undefined) {
		return { kind: "error", status: 400 };
	}
	if (!Number.isSafeInteger(version) || version < 1) return { kind: "error", status: 400 };
	let widget: Reference<typeof WidgetKind.contract>;
	try {
		// Checked against their schemas just above.
		widget = await ctx.get(WidgetKind.contract, { workspace: asked as WorkspaceId, thing: named as WidgetId });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		throw error;
	}
	try {
		// Read lets a person in: its `frame` is the person's way to a version. The HTML comes from the store, as Read
		// gives no person the HTML itself (Source is agents').
		if (widget.frame === undefined) return { kind: "error", status: 403 };
		const read = await (await ctx.get(WidgetsStore, {})).read({ widget: named as WidgetId, version }, ctx);
		return { kind: "html", body: framedPage(read.html), headers: frameHeaders(request.framer) };
	} catch (error) {
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		throw error;
	} finally {
		widget.release();
	}
}
