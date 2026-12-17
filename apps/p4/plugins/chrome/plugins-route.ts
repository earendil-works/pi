// The Plugins app's addresses (target §21, "Plugins"): the list, a plugin's view and one of its topics, each plugin by
// the id its row holds. A plugin holding its name is `plugin/<name>`; a folder holding none (refused, or shadowed by a
// copy of its name in a folder of another name) is `folder/<path>`, its Chord name as one segment; the copy Chord
// shadowed under the same Chord name (a stack of two roots: at most one per name) is `shadowed/<path>`. The second
// segment says which id follows, so every address reads one way; `topic/<topic>` after it opens one of its topics.
// `policy` alone is the owner's Policy page (`policy-page.tsx`).

import { type PluginName, type PluginPath, shadowedInStack } from "@earendil-works/p4/v1";
import type { PluginEntry } from "@earendil-works/p4/v1/control";
import { homePath, navigate, type RouteShape, useLinkHref } from "@earendil-works/p4/v1/web";
import { useContext } from "react";
import { PluginsApp, PluginsSettingsNavigation } from "./contract.web.ts";

/** Which plugin a view shows: by its name, by its folder's Chord name, or the copy Chord shadowed under one. */
export type PluginId =
	| { readonly kind: "plugin"; readonly name: PluginName }
	| { readonly kind: "folder"; readonly path: PluginPath }
	| { readonly kind: "shadowed"; readonly path: PluginPath };

/** Where the Plugins app is: its list, a plugin's view, one of a plugin's topics, or the Policy page. */
export type PluginsRoute =
	| { readonly kind: "list" }
	| { readonly kind: "policy" }
	| { readonly kind: "view"; readonly id: PluginId }
	| { readonly kind: "topic"; readonly id: PluginId; readonly topic: string };

/** The piece of the Plugins app (see the file's head). */
export const pluginsRoute: RouteShape<PluginsRoute> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: { kind: "list" }, inner: [] };
		if (segments.length === 1 && segments[0] === "policy") return { value: { kind: "policy" }, inner: [] };
		// Segments read back from the address (a trust boundary): anything may be typed into one.
		const [kind, value, topicMark, topic, ...rest] = segments;
		if (value === undefined || value === "" || rest.length > 0) return undefined;
		const id = idOf(kind, value);
		if (id === undefined) return undefined;
		if (topicMark === undefined) return { value: { kind: "view", id }, inner: [] };
		return topicMark === "topic" && topic !== undefined && TOPIC.test(topic)
			? { value: { kind: "topic", id, topic }, inner: [] }
			: undefined;
	},
	format: (value) => {
		if (value.kind === "list") return [];
		if (value.kind === "policy") return ["policy"];
		const id = value.id.kind === "plugin" ? [value.id.kind, value.id.name] : [value.id.kind, value.id.path];
		return value.kind === "view" ? id : [...id, "topic", value.topic];
	},
};

/** A plugin's id of its kind and value segments, `undefined` for another kind. */
function idOf(kind: string | undefined, value: string): PluginId | undefined {
	switch (kind) {
		case "plugin":
			return { kind, name: value as PluginName };
		case "folder":
		case "shadowed":
			return { kind, path: value as PluginPath };
		default:
			return undefined;
	}
}

/** A topic's name, as the plugin's `docs/<topic>.md` (the control plugin lists only such names). */
const TOPIC = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The Plugins app's address at `route`, in the home form. */
export function pluginsPath(route: PluginsRoute): string {
	return homePath(pluginsRoute.format(route), PluginsApp);
}

/** Links stay in their Settings pane when that host supplies an address. */
export function usePluginsHref(): (route: PluginsRoute) => string {
	const embedded = useContext(PluginsSettingsNavigation);
	const href = useLinkHref();
	return (route) => (embedded === undefined ? href(pluginsPath(route)) : embedded.href(pluginsRoute.format(route)));
}

/** Moves a control to a Plugins screen by the address of the host showing it. */
export function usePluginsOpen(): (route: PluginsRoute) => void {
	const embedded = useContext(PluginsSettingsNavigation);
	return (route) => {
		if (embedded === undefined) navigate(pluginsPath(route));
		else embedded.open(pluginsRoute.format(route));
	};
}

/**
 * The id row `row` is shown under among `rows`: its name while it holds it (neither refused nor shadowed); `shadowed`
 * for a copy Chord shadowed under the same Chord name (by the row of that name, or by a broken folder that is no row);
 * else its folder.
 */
export function idOfRow(row: PluginEntry): PluginId {
	const { state, manifest } = row;
	if (manifest !== null && holdsName(row)) return { kind: "plugin", name: manifest.name };
	return state.kind === "shadowed" && chordShadowed(row)
		? { kind: "shadowed", path: row.plugin }
		: { kind: "folder", path: row.plugin };
}

/** Whether `row` holds its manifest's name: chosen (on, off, failed, changed…), neither refused nor shadowed. */
export function holdsName(row: PluginEntry): boolean {
	const { kind } = row.state;
	return kind !== "refused" && kind !== "refused_running" && kind !== "shadowed";
}

/**
 * Whether a shadowed `row` is shadowed by Chord's stack (the same Chord name in the more specific root: a row of its own
 * Chord name, or a broken folder that is no row), not by a copy of its manifest's name in a folder of another name.
 */
function chordShadowed(row: PluginEntry): boolean {
	return row.state.kind === "shadowed" && shadowedInStack(row.plugin, row.state.by);
}

/** The row `id` names among `rows`, `undefined` when none of them is it. */
export function rowOf(rows: readonly PluginEntry[], id: PluginId): PluginEntry | undefined {
	switch (id.kind) {
		case "plugin":
			return rows.find((row) => row.manifest?.name === id.name && holdsName(row));
		case "folder":
			return rows.find((row) => row.plugin === id.path && !chordShadowed(row));
		case "shadowed":
			return rows.find((row) => row.plugin === id.path && chordShadowed(row));
	}
}
