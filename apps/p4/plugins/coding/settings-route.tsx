// Settings replaces the main area. Keep the last ordinary screen, including a session's focused tab or subagent,
// across moves within Settings. Close returns there; Back still undoes one move at a time. The Manage rows the app's
// Settings faces offer (`codingManage`): a place's without Move, Archive and Delete (its rail row's ⋯ has them), a
// thing's with Move and Delete.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import {
	homePath,
	redirect,
	type SettingsManage,
	type SettingsTarget,
	type Target,
	useLinks,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import type { ViewPick } from "@earendil-works/p4/v1/web/kit";
import { createContext, useCallback, useLayoutEffect, useRef } from "react";
import { type CodingRoute, codingRoute, MAIN } from "./app-route.ts";
import { CodingApp } from "./contract.ts";

/**
 * The Manage rows the coding app's Settings face of `target` offers: a place's Move, Archive and Delete live on its rail
 * row's ⋯ already (every place has one), so a place's face leaves them out; a thing has a rail row only with things
 * shown, so its face keeps Move and Delete.
 */
export function codingManage(target: SettingsTarget): readonly SettingsManage[] {
	return target.kind === "thing" ? THING_MANAGE : PLACE_MANAGE;
}

const PLACE_MANAGE: readonly SettingsManage[] = ["opensWith", "inheritThings"];

const THING_MANAGE: readonly SettingsManage[] = ["opensWith", "move", "delete"];

/** Opens the current screen's settings, in the app or the host of a placed session frame. */
export const OpenSettings = createContext<() => void>(() => {});

/**
 * Remember only screens with a view: a thing whose only view is Settings must never be its own exit. Answers one
 * function while the route stays (and whether the focus shows only Settings): the rail's foot takes it.
 */
export function useSettingsExit(
	focus: Target | null,
	root: WorkspaceId | undefined,
	route: ViewRoute<CodingRoute>,
	hosted: ViewPick | undefined,
) {
	const links = useLinks();
	const previous = useRef<(() => void) | undefined>(undefined);
	useLayoutEffect(() => {
		if (route.value.kind === "settings" || hosted?.kind === "loading" || hosted?.kind === "settings") return;
		const piece = [...codingRoute.format(route.value), ...route.inner];
		const target = focus ?? (root === undefined ? undefined : { kind: "workspace" as const, workspace: root });
		previous.current = () => {
			if (target === undefined) redirect(homePath(piece, { kind: "app", app: CodingApp }));
			else links.replace(target, { kind: "piece", piece });
		};
	}, [focus, root, route, hosted, links]);
	const onlySettings = hosted?.kind === "settings";
	return useCallback(() => {
		if (previous.current !== undefined) previous.current();
		else if (onlySettings) redirect(homePath([], { kind: "app", app: CodingApp }));
		else route.replace(MAIN);
	}, [onlySettings, route]);
}
