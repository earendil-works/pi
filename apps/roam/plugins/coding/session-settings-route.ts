// The addresses inside Coding's Session Settings tab.

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Destination, RouteShape } from "@earendil-works/pi-roam/v1/web";
import { codingRoute } from "./app-route.ts";
import { CodingApp } from "./plugin.ts";
import { codingWeb } from "./web-plugin.ts";

/**
 * A thing's Settings face in the session's Settings tab: as seen from the session, or from `workspace`, where a thing
 * open in the session lives above it (its tab's Settings).
 */
export type SessionSettingsDetail = {
	readonly kind: "thing";
	readonly thing: ThingId;
	readonly workspace?: WorkspaceId;
};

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
		const [kind, thing, workspace] = piece;
		if (piece.length === 0) return { value: SESSION_SETTINGS_OVERVIEW, inner: [] };
		if (piece.length === 2 && kind === "thing" && thing)
			return { value: { kind, thing: thing as ThingId }, inner: [] };
		if (piece.length === 3 && kind === "thing" && thing && workspace)
			return { value: { kind, thing: thing as ThingId, workspace: workspace as WorkspaceId }, inner: [] };
		return undefined;
	},
	format: (page) => {
		if (page.kind === "things") return [];
		return ["thing", page.thing, ...(page.workspace === undefined ? [] : [page.workspace])];
	},
};
