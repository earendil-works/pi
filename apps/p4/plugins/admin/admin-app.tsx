// Super Admin, the global app `@earendil-works/p4-admin.app` (target §21, "Super Admin"): the whole tree on the left,
// what is opened on the right in a pane grid, for any reader, at home or on any path. It gets `AppProps` (`root: null`;
// the path rows from Pi to the focus, inert ancestors included; the focus; its piece, `adminRoute`). Opened on a path,
// the tree opens the path's nodes and the focus's tab opens, its face written into the address in place. On a phone
// (below 48rem) it shows one tree level per address (`w.<ws>~tree`) or the focused tab under the grid's chips, with a
// way back to the tree.

import { IconButton } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	AccountTreeIcon,
	type AppProps,
	MoveDialog,
	type MoveDialogProps,
	type PaneId,
	useErrorText,
	useMe,
	useMessages,
	useNarrowViewport,
	usePathRows,
	type ViewHost,
} from "@earendil-works/p4/v1/web";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./admin.module.css";
import { type AdminHost, AdminMarks, AdminProvider } from "./admin-context.ts";
import { adminGridKey } from "./admin-grid.ts";
import { type AdminPiece, paneOf } from "./admin-route.ts";
import { type AdminTabs, TabAdmissions, TabsArea, useAdminTabs } from "./admin-tabs.tsx";
import { AdminTree, TreeLevel } from "./admin-tree.tsx";
import { messages } from "./messages.ts";

/** Super Admin (see the file's head). */
export function SuperAdmin({ path, focus, route }: AppProps<AdminPiece>) {
	const narrow = useNarrowViewport();
	const me = useMe();
	const owner = me === undefined ? undefined : me.kind === "person" && me.owner;
	const errorText = useErrorText();
	// The grid is the person's per device and per path Super Admin is opened on (home its own).
	const tabs = useAdminTabs(adminGridKey(path.at(-1)?.workspace), route);
	const [marks] = useState(() => new AdminMarks());
	const [pinned, setPinned] = useState<WorkspaceId | undefined>(undefined);
	// The workspace Move to was opened for: its dialog is the app's, outliving the node that leaves its level.
	const [moving, setMoving] = useState<Pick<MoveDialogProps, "parent" | "workspace" | "kind"> | undefined>(undefined);
	const value = route.value;
	const focusedTarget =
		tabs.focused === undefined || tabs.focused.tab.kind === "plugins" ? undefined : tabs.focused.tab;
	const located = usePathRows(focusedTarget);
	const pinnedRows = usePathRows(pinned === undefined ? undefined : { kind: "workspace", workspace: pinned });
	const locatedRows = located.kind === "ready" ? located.rows : undefined;
	const pinnedPath = pinnedRows.kind === "ready" ? pinnedRows.rows : undefined;
	const opened = useMemo(
		() => new Set([...path, ...(locatedRows ?? []), ...(pinnedPath ?? [])].map(({ workspace }) => workspace)),
		[path, locatedRows, pinnedPath],
	);
	const focused = tabs.focused?.pane;
	useLayoutEffect(() => marks.follow(focused, opened), [marks, focused, opened]);
	useOpenFocus(focus, route);
	// A phone's tree level opened at desktop width: no tab, that node opened (replaced: no Back step).
	const level = !narrow && value?.kind === "level" ? value.workspace : undefined;
	useEffect(() => {
		if (level === undefined) return;
		setPinned(level);
		route.replace(undefined);
	}, [level, route]);
	// The parts get one stable value for the app's life (the tabs' actions are; the error text is read at the call).
	const { act } = tabs;
	const latestError = useRef(errorText);
	latestError.current = errorText;
	const admin = useMemo<AdminHost>(
		() => ({
			open: act.open,
			run: (call, done) =>
				call(BACKGROUND_CONTEXT).then(
					() => marks.say(done),
					(failure: unknown) => marks.say(latestError.current(failure)),
				),
			move: setMoving,
			marks,
			owner,
			narrow,
		}),
		[act, marks, owner, narrow],
	);
	// A face naming a view opens the tab on that view; Settings on its Settings; none (or an app's face, which a tab
	// can't draw) opens or focuses the tab as it is, the order resolving a new one. One value for the app's life, so no
	// tab renders again for a new view host.
	const host = useMemo<ViewHost>(
		() => ({
			openTarget: (target, face) =>
				face?.kind === "view"
					? act.show(target, face)
					: act.open(target, face?.kind === "settings" ? "settings" : undefined),
		}),
		[act],
	);
	return (
		<AdminProvider value={admin}>
			<div className={styles.app} data-admin-app={narrow ? "phone" : "desktop"}>
				<TabAdmissions tabs={tabs} />
				{narrow ? (
					<PhoneAdmin tabs={tabs} host={host} route={route} />
				) : (
					<>
						<aside className={styles.treePane}>
							<AdminTree />
						</aside>
						<main className={styles.grid}>
							<TabsArea tabs={tabs} host={host} narrow={false} />
						</main>
					</>
				)}
				{moving === undefined ? null : <MoveDialog {...moving} onClose={() => setMoving(undefined)} />}
			</div>
		</AdminProvider>
	);
}

/**
 * Opens the focus's tab when Super Admin is opened on a path with no tab named, once per focus: closing it later, or
 * closing a tab the address named, doesn't bring it back. The key is written in place, its face resolved by the tabs.
 */
function useOpenFocus(focus: AppProps<AdminPiece>["focus"], route: AppProps<AdminPiece>["route"]): void {
	const done = useRef<PaneId | undefined>(undefined);
	const pane = focus === null ? undefined : paneOf(focus);
	const named = route.value !== undefined;
	useEffect(() => {
		if (focus === null || pane === undefined || done.current === pane) return;
		done.current = pane;
		if (!named) route.replace({ kind: "tab", tab: focus, face: undefined });
	}, [named, focus, pane, route]);
}

/** The phone's form: the focused tab under the grid's chips (with the way to its tree level), else a tree level. */
function PhoneAdmin({
	tabs,
	host,
	route,
}: {
	readonly tabs: AdminTabs;
	readonly host: ViewHost;
	readonly route: AppProps<AdminPiece>["route"];
}) {
	const { t } = useMessages(messages);
	const value = route.value;
	if (value?.kind === "tab") {
		const tab = value.tab;
		return (
			<>
				<div className={styles.phoneBar}>
					<IconButton
						aria-label={t("tree")}
						className={styles.touch}
						data-admin-to-tree=""
						hierarchy="tertiary"
						onClick={() =>
							tab.kind === "plugins"
								? route.go(undefined)
								: route.go({ kind: "level", workspace: tab.workspace })
						}
					>
						<AccountTreeIcon />
					</IconButton>
				</div>
				<TabsArea tabs={tabs} host={host} narrow />
			</>
		);
	}
	return <TreeLevel workspace={value?.kind === "level" ? value.workspace : undefined} route={route} />;
}
