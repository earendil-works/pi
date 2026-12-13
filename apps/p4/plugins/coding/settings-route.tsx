// Settings replaces the main area. Keep the last ordinary screen, including a session's focused tab or subagent,
// across moves within Settings. Close returns there; Back still undoes one move at a time.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import {
	homePath,
	redirect,
	type SettingsManage,
	type Target,
	useLinks,
	type ViewPick,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { createContext, useLayoutEffect, useRef } from "react";
import { type CodingRoute, codingRoute, MAIN } from "./app-route.ts";
import { CodingApp } from "./contract.ts";

/** Move, Archive and Delete live in the rail and the row sheets already. */
export const CODING_MANAGE: readonly SettingsManage[] = ["opensWith", "inheritThings"];

/** Opens the current screen's settings, in the app or the host of a placed session frame. */
export const OpenSettings = createContext<() => void>(() => {});

/** Remember only screens with a view: a thing whose only view is Settings must never be its own exit. */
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
	return () => {
		if (previous.current !== undefined) previous.current();
		else if (hosted?.kind === "settings") redirect(homePath([], { kind: "app", app: CodingApp }));
		else route.replace(MAIN);
	};
}
