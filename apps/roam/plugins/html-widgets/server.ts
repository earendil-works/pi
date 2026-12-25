// The HTML widgets plugin on the server: the kind and the widget route that serves a version into its sandboxed frame.
// The things layer makes, links, admits and deletes widgets. A make's first version is written before the commit that
// makes the widget (`making`); its versions go when the thing goes (`deleted`).
//
// The route holds the widget as the person its address signs in, so admission applies (403 without Read). It serves the
// HTML under the widget's own CSP, framed by the Pi's page and the Radius shell around it (`request.framer`), and only
// while the hold still has Read: a withdrawal while the version is read refuses the body.

import {
	type Ctx,
	callerKeyOf,
	checkValue,
	contribute,
	defineFacet,
	type FacetHost,
	forbidden,
	invalid,
	isChordError,
	type JsonValue,
	NO_TIME,
	type PiRoamPrincipal,
	type Reference,
	type Self,
	type Watchable,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import {
	abortWhenLost,
	Gives,
	Http,
	type HttpRequest,
	type HttpResponse,
	ServerRuntime,
	thingServer,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	type FrameRow,
	type PresentRow,
	type VersionRow,
	WIDGET_SWITCHES,
	type WidgetErrors,
	WidgetId,
	WidgetKind,
	WidgetToolsKind,
} from "./contract.ts";
import { framedPage, frameHeaders } from "./frame.ts";
import { OpenFrames, serveOpenFrames } from "./frames.ts";
import { messages } from "./messages.ts";
import { FRAME_PATH, framePath } from "./own.ts";
import { htmlWidgetsPlugin } from "./plugin.ts";
import { sent } from "./sends.ts";
import { serveStore, WidgetsStore } from "./store.ts";

/** No open frame: a widget's `frames` while none is listed. */
const NO_FRAMES: FrameRow[] = [];

/** The widget tools' switches, a value per thing (`switchesValue`). */
const WidgetToolSwitches = htmlWidgetsPlugin.thingValue(WidgetToolsKind, "switches", switchesValue(WIDGET_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, WidgetToolsKind, WIDGET_SWITCHES, WidgetToolSwitches);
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
			// Pinned while the widget's object lives: every holder gets its changes as Chord's deltas.
			const state = store.states.at(thing);
			return {
				newest: () => newest,
				widgetState: () => state,
				changeState: ({ ops }, ctx) => store.changeState({ widget: thing, ops }, ctx),
				frames: () => self.derive([hub.byWidget], ([by]) => by[thing] ?? NO_FRAMES),
				present: () => presentOf(self, hub, thing),
				run: (args, ctx) => hub.run({ widget: thing, ...args }, ctx),
				send: (args, ctx) => sent({ host: runtime.value.host, workspace, widget: thing, given, place }, args, ctx),
				errors: () => errorsOf(self, store, thing, newest),
				readVersion: ({ version }, ctx) =>
					store.read({ widget: thing, ...(version === undefined ? {} : { version }) }, ctx),
				frame: async ({ version }, ctx) => {
					// The newest is known without reading its HTML; another version is checked by its number alone.
					const shown =
						version === undefined
							? newest.value.version
							: (await store.versions.one.page({ widget: thing, version }, 1, ctx)).items.length === 1
								? version
								: missing(thing, version);
					const path = framePath(workspace, thing, shown);
					// Asked at the call: framing is a person's, and a kind's object starts without the sign-in plugin.
					return {
						version: shown,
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
		/** Its versions, errors and state go with it. The things layer may run this again; `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(WidgetsStore, {})).clear({ widget: thing }, ctx);
		},
	});
	serveFrames(host);
});

/** Nobody: a widget's `present` while none of its frames is listed. */
const NO_ONE: PresentRow[] = [];

/** No live values: a widget's while none of its frames set one. */
const NO_VALUES: Readonly<Record<string, JsonValue>> = {};

/**
 * Who has `widget` open with their live values (`pi.presence`): its listed frames (`frames`' rows) each with the value it
 * set last, `null` for none. The rows are made again only when the widget's own frames or values change: another
 * widget's leave both objects as they were.
 */
function presentOf(
	self: Self<PiRoamPrincipal>,
	hub: Reference<typeof OpenFrames>,
	widget: WidgetId,
): Watchable<PresentRow[]> {
	let frames: readonly FrameRow[] | undefined;
	let values: Readonly<Record<string, JsonValue>> | undefined;
	let rows = NO_ONE;
	return self.derive([hub.byWidget, hub.values], ([byWidget, byValues]) => {
		const own = byWidget[widget] ?? NO_FRAMES;
		const set = Object.hasOwn(byValues, widget) ? byValues[widget]! : NO_VALUES;
		if (own === frames && set === values) return rows;
		frames = own;
		values = set;
		rows =
			own.length === 0
				? NO_ONE
				: own.map(({ frame, by, name, version, since, visible }) => ({
						frame,
						by,
						name,
						version,
						since,
						visible,
						value: Object.hasOwn(set, frame) ? set[frame]! : null,
					}));
		return rows;
	});
}

/** The refusal of a version the widget doesn't have, as the store words it. */
function missing(widget: WidgetId, version: number): never {
	throw invalid("args", `html-widgets: ${widget} has no version ${version}`, {
		message: messages.message("noVersion"),
	});
}

/**
 * No version: what `newest` shows for a widget whose versions are gone (its `deleted` ran); a make writes the first
 * before the widget exists.
 */
const NO_VERSION: VersionRow = { version: 1, writtenAt: NO_TIME };

/** The widget's newest version: the key's last row. */
function newestOf(
	self: Self<PiRoamPrincipal>,
	store: Reference<typeof WidgetsStore>,
	widget: WidgetId,
): Watchable<VersionRow> {
	const rows = self.liveQuery(store.versions.ofWidget, { widget }, { first: 1 });
	return self.derive([rows], ([{ rows }]) => rows[0] ?? NO_VERSION);
}

/** What the newest version reported: its stored row while it is the newest's, else none for the newest. */
function errorsOf(
	self: Self<PiRoamPrincipal>,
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
function nameOf(principal: PiRoamPrincipal | undefined): string {
	return principal?.kind === "person" ? principal.name : "";
}

/**
 * Address `path` signed in as `principal`'s sign-in for one request (a frame loads it once; a view asks again for each
 * load), refused for a caller signed in otherwise (an agent, a bearer token): a link carries no bearer token.
 */
async function signedUrl(
	signIns: Reference<typeof SignIns>,
	principal: PiRoamPrincipal | undefined,
	path: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<string> {
	if (principal?.kind !== "person" || principal.signIn === undefined) {
		throw forbidden("html-widgets: framing a widget needs a person's sign-in", {
			message: messages.message("noSignIn"),
		});
	}
	return (await signIns.urlToken({ signIn: principal.signIn, path }, ctx)).url;
}

/** What the Pi's page CSP needs: a frame of the widget route, which is the Pi's own origin (sandboxed by its own CSP). */
const FRAME_SOURCES: Readonly<Record<string, readonly string[]>> = { "frame-src": ["'self'"] };

/** Serves the widget route on `host`, and lets the Pi's page frame it. */
function serveFrames(host: FacetHost<PiRoamPrincipal>): void {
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
	// Checked against their schemas just above.
	const workspace = asked as WorkspaceId;
	const id = named as WidgetId;
	let widget: Reference<typeof WidgetKind.contract>;
	try {
		widget = await ctx.get(WidgetKind.contract, { workspace, thing: id });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		throw error;
	}
	// Read withdrawn while the version is read cuts the read, and no body goes.
	const lost = new AbortController();
	try {
		// Read lets a person in: its `frame` is the person's way to a version. The HTML comes from the store, as Read
		// gives no person the HTML itself (Source is agents').
		if (widget.frame === undefined) return { kind: "error", status: 403 };
		abortWhenLost(widget, "frame", lost, ctx);
		const read = await (await ctx.get(WidgetsStore, {})).read(
			{ widget: id, version },
			withAbortSignal(lost.signal, ctx),
		);
		if (lost.signal.aborted) return { kind: "error", status: 403 };
		return { kind: "html", body: framedPage(read.html), headers: frameHeaders(request.framer) };
	} catch (error) {
		if (lost.signal.aborted) return { kind: "error", status: 403 };
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		throw error;
	} finally {
		lost.abort();
		widget.release();
	}
}
