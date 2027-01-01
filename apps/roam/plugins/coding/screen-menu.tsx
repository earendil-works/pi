// The ⋯ of a thing or a place shown by itself in the main area (opened by a link, a search or the rail, in no session's
// tab), in the window's title bar: what its tab's menu would offer, drawn by the tabs' own ⋯ (`PaneTabMenu`) as one tab
// that can't close. Share… where the reader may share it, Settings, then the plugins' items (`tab-items.ts`). What it may
// is read from where the thing is, never from its place: a guest let in on the thing alone has no role there. None for a
// person or a group, nor where nothing is found; an app of its own (a thing installed as a window) draws no such screen.

import type { Target } from "@earendil-works/pi-roam/v1/web";
import { locatedThing, ManageDialog, useLinks, useLocate, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { useThingFaces } from "@earendil-works/pi-roam/v1/web/kit";
import { type PaneId, PaneTabMenu, type TabShows } from "@earendil-works/pi-roam/v1/web/layout";
import { useMemo, useState } from "react";
import { useShown } from "./screen-title.tsx";
import { offering } from "./tab-items.ts";

/** The ⋯ of what the main area shows (see the file's head). */
export function ScreenMenu({ target }: { readonly target: Target }) {
	return target.kind === "thing" || target.kind === "workspace" ? <ShownMenu target={target} /> : null;
}

/** What has the menu: a thing as seen from a workspace, or a workspace. */
type MenuTarget = Extract<Target, { readonly kind: "thing" | "workspace" }>;

function ShownMenu({ target }: { readonly target: MenuTarget }) {
	const links = useLinks();
	const { name, Icon } = useShown(target);
	const located = useLocate(target);
	const faces = useThingFaces();
	const place = useWorkspace(target.kind === "workspace" ? target.workspace : undefined, NO_READ);
	const row = locatedThing(located);
	const kind =
		row?.kind ?? (located.kind === "ready" && located.placement === "workspace" ? located.row.kind : undefined);
	const mayShare =
		row === undefined
			? place.kind === "ready" && place.held.can.share !== undefined
			: row.shares && faces(row.kind).share;
	const [sharing, setSharing] = useState(false);
	const shows = useMemo((): TabShows | undefined => {
		if (kind === undefined) return undefined;
		const host = { kind: "workspace", workspace: target.workspace } as const;
		const shown: TabShows =
			target.kind === "thing"
				? { host, kind: "thing", target, thingKind: kind }
				: { host, kind: "workspace", target, workspaceKind: kind };
		return offering(shown, {
			share: mayShare ? () => setSharing(true) : undefined,
			settings: () => links.open(target, { kind: "settings" }),
		});
	}, [target, kind, mayShare, links]);
	if (shows === undefined) return null;
	return (
		<>
			<TitleBarItem>
				<PaneTabMenu
					onClose={nothing}
					onShow={nothing}
					shown={SCREEN}
					tabs={[{ pane: SCREEN, title: name, closable: false, icon: Icon, shows }]}
				/>
			</TitleBarItem>
			{sharing ? (
				<ManageDialog
					onClose={() => setSharing(false)}
					thing={target.kind === "thing" ? target.thing : undefined}
					workspace={target.workspace}
				/>
			) : null}
		</>
	);
}

/** A hold reading no member. */
const NO_READ = [] as const;

/** The one tab the menu is over: made here, where the menu gets it. */
const SCREEN = "screen" as PaneId;

/** The one tab shows already and never closes. */
function nothing(): void {}
