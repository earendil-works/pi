// The addresses inside Coding's Session Settings tab.

import type { ThingId } from "@earendil-works/p4/v1";
import type { Destination, RouteShape } from "@earendil-works/p4/v1/web";
import { codingRoute } from "./app-route.ts";
import { CodingApp } from "./plugin.ts";
import { codingWeb } from "./web-plugin.ts";

/** An existing Settings face opened from the session list. */
export type SessionSettingsDetail =
	| { readonly kind: "share" | "manage" }
	| { readonly kind: "thing"; readonly thing: ThingId };

/** The overview or a detail inside the tab. */
export type SessionSettingsPage = { readonly kind: "things" } | SessionSettingsDetail;

/** The Session Settings side entry, shared by the rail menu and the tab host. */
export const SessionSettingsPart = codingWeb.sidePart<SessionSettingsPage>("session-settings");

/** The session's Settings destination from its row menu. */
export const SESSION_SETTINGS_DESTINATION: Destination = {
	kind: "app",
	app: CodingApp,
	piece: codingRoute.format({ kind: "side", part: SessionSettingsPart.part }),
};

/** The overview's address in the tab has no segments. */
export const SESSION_SETTINGS_OVERVIEW: SessionSettingsPage = { kind: "things" };

/** Existing thing ids are resolved through Settings, so links keep the workspace's access checks. */
export const sessionSettingsRoute: RouteShape<SessionSettingsPage> = {
	parse: (piece) => {
		const [kind, thing] = piece;
		if (piece.length === 0) return { value: SESSION_SETTINGS_OVERVIEW, inner: [] };
		if (piece.length === 1 && (kind === "share" || kind === "manage")) return { value: { kind }, inner: [] };
		if (piece.length === 2 && kind === "thing" && thing)
			return { value: { kind, thing: thing as ThingId }, inner: [] };
		return undefined;
	},
	format: (page) => {
		if (page.kind === "things") return [];
		return page.kind === "thing" ? ["thing", page.thing] : [page.kind];
	},
};
