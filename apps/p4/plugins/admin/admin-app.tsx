// Super Admin, the global app `admin.app` (target §21, "Super Admin"): the whole tree on the left, what is opened on
// the right in a pane grid, for any reader, at home or on any path. It gets `AppProps` (`root: null`; the path rows from
// Pi to the focus, inert ancestors included; the focus; its piece, `adminRoute`). Opened on a path, the tree opens the
// path's nodes and the focus's tab opens, its face written into the address in place. On a phone (below 48rem) it shows
// one tree level per address (`w.<ws>~tree`) or the focused tab under the grid's chips, with a way back to the tree.

import { IconButton } from "@earendil-works/elanor-react";
import {
	AccountTreeIcon,
	type AppProps,
	useMe,
	useMessages,
	useNarrowViewport,
	usePathRows,
	type ViewHost,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./admin.module.css";
import { type AdminHost, AdminProvider, type Revealed } from "./admin-context.ts";
import { type AdminPiece, keyText } from "./admin-route.ts";
import { type AdminTabs, TabsArea, useAdminTabs } from "./admin-tabs.tsx";
import { AdminTree, TreeLevel } from "./admin-tree.tsx";
import { messages } from "./messages.ts";

/** Super Admin (see the file's head). */
export function SuperAdmin({ path, focus, route }: AppProps<AdminPiece>) {
	const narrow = useNarrowViewport();
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// The grid is the person's per device and per path Super Admin is opened on (home its own).
	const tabs = useAdminTabs(`admin.${path.at(-1)?.id ?? "home"}`, route);
	const [revealed, reveal] = useState<Revealed | undefined>(undefined);
	const [notice, notify] = useState<string | undefined>(undefined);
	const [pinned, setPinned] = useState<string | undefined>(undefined);
	const value = route.value;
	const focusedTarget =
		tabs.focused === undefined || tabs.focused.tab.kind === "plugins" ? undefined : tabs.focused.tab;
	const located = usePathRows(focusedTarget);
	const pinnedRows = usePathRows(pinned === undefined ? undefined : { kind: "workspace", workspace: pinned });
	const locatedRows = located.kind === "ready" ? located.rows : undefined;
	const pinnedPath = pinnedRows.kind === "ready" ? pinnedRows.rows : undefined;
	const opened = useMemo(
		() => new Set([...path, ...(locatedRows ?? []), ...(pinnedPath ?? [])].map(({ id }) => id)),
		[path, locatedRows, pinnedPath],
	);
	useOpenFocus(focus, route);
	// A phone's tree level opened at desktop width: no tab, that node opened (replaced: no Back step).
	const level = !narrow && value?.kind === "level" ? value.workspace : undefined;
	useEffect(() => {
		if (level === undefined) return;
		setPinned(level);
		route.replace(undefined);
	}, [level, route]);
	const admin: AdminHost = {
		open: tabs.open,
		focused: tabs.focused?.key,
		opened,
		revealed,
		reveal,
		notice,
		notify,
		owner,
		narrow,
	};
	const host: ViewHost = { openTarget: (target, face) => tabs.open(target, face) };
	return (
		<AdminProvider value={admin}>
			<div className={styles.app} data-admin-app={narrow ? "phone" : "desktop"}>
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
			</div>
		</AdminProvider>
	);
}

/**
 * Opens the focus's tab when Super Admin is opened on a path with no tab named, once per focus (closing it later
 * doesn't bring it back): the key written in place, its face resolved by the tabs.
 */
function useOpenFocus(focus: AppProps<AdminPiece>["focus"], route: AppProps<AdminPiece>["route"]): void {
	const done = useRef<string | undefined>(undefined);
	const key = focus === null ? undefined : keyText(focus);
	const named = route.value !== undefined;
	useEffect(() => {
		if (named || focus === null || key === undefined || done.current === key) return;
		done.current = key;
		route.replace({ kind: "tab", tab: focus, face: undefined });
	}, [named, focus, key, route]);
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
	return (
		<TreeLevel
			workspace={value?.kind === "level" ? value.workspace : undefined}
			onLevel={(workspace) => route.go({ kind: "level", workspace })}
		/>
	);
}
