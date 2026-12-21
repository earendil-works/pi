// Settings and Inbox replace the main area. Both keep the last ordinary screen, including a session's
// focused tab or subagent, across moves within either page. Back still undoes one move at a time.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	homePath,
	redirect,
	type SettingsManage,
	type SettingsTarget,
	type Target,
	useLinks,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import type { ViewPick } from "@earendil-works/pi-roam/v1/web/kit";
import { useCallback, useLayoutEffect, useRef } from "react";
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

/**
 * Remember only screens with a view. A thing whose only view is Settings must never be its own exit.
 */
export function useRailExit(
	focus: Target | null,
	root: WorkspaceId | undefined,
	route: ViewRoute<CodingRoute>,
	hosted: ViewPick | undefined,
) {
	const links = useLinks();
	const previous = useRef<(() => void) | undefined>(undefined);
	useLayoutEffect(() => {
		if (route.value.kind === "settings" || route.value.kind === "inbox") return;
		if (hosted?.kind === "loading" || hosted?.kind === "settings") return;
		const piece = [...codingRoute.format(route.value), ...route.inner];
		const target = focus ?? (root === undefined ? undefined : { kind: "workspace" as const, workspace: root });
		previous.current = () => {
			if (target === undefined) redirect(homePath(piece, CodingApp));
			else links.replace(target, { kind: "piece", piece });
		};
	}, [focus, root, route, hosted, links]);
	const onlySettings = hosted?.kind === "settings";
	return useCallback(() => {
		if (previous.current !== undefined) previous.current();
		else if (onlySettings) redirect(homePath([], CodingApp));
		else route.replace(MAIN);
	}, [onlySettings, route]);
}
