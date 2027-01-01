// Session Settings: the session's Settings face in a tab, a thing's Settings in the tab or in a drawer on phones.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { KindName, SessionId } from "@earendil-works/pi-roam/v1";
import { BackupKind } from "@earendil-works/pi-roam/v1/backup";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import { VaultSettingsKind } from "@earendil-works/pi-roam/v1/secrets";
import {
	ChevronLeftIcon,
	SettingsIcon,
	useLinks,
	useMessages,
	useNarrowViewport,
	useSheet,
	type ViewHost,
	ViewHostProvider,
} from "@earendil-works/pi-roam/v1/web";
import { SettingsDetailSheet, ThingSettingsPane, WorkspaceSettingsPane } from "@earendil-works/pi-roam/v1/web/things";
import { type SidePartProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import {
	SESSION_SETTINGS_OVERVIEW,
	type SessionSettingsDetail,
	type SessionSettingsPage,
	SessionSettingsPart,
	sessionSettingsRoute,
} from "./session-settings-route.ts";
import { codingManage } from "./settings-route.tsx";

/** Pi-wide controls live on Global's Settings face. */
const GLOBAL_KINDS: ReadonlySet<KindName> = new Set([BackupKind.name, RadiusAccount.name, VaultSettingsKind.name]);
const DETAIL = "detail";

/** A single Settings tab for the session, with the selected thing addressed inside it. */
export const sessionSettingsPart = sidePart({
	token: SessionSettingsPart,
	title: messages.message("settings"),
	icon: SettingsIcon,
	component: SessionSettings,
	opens: "open",
	route: sessionSettingsRoute,
});

function SessionSettings({ session, route }: SidePartProps<SessionSettingsPage>) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const drawerOpen = sheet.isOpen(DETAIL);
	const [drawer, setDrawer] = useState<SessionSettingsDetail>();
	const page = route.value;
	const above = page.kind === "thing" ? page.workspace : undefined;
	useEffect(() => {
		if (!narrow && drawerOpen) sheet.close();
	}, [narrow, drawerOpen, sheet]);
	const select = useCallback(
		(detail: SessionSettingsDetail) => {
			if (!narrow || page.kind !== "things") return route.go(detail);
			setDrawer(detail);
			sheet.open(DETAIL);
		},
		[narrow, page.kind, route, sheet],
	);
	const host = useMemo<ViewHost>(
		() => ({
			open: (target, to) => {
				if (target.workspace === session && to?.kind === "settings") {
					if (target.kind === "thing") {
						select({ kind: "thing", thing: target.thing });
						return;
					}
					if (target.kind === "workspace") {
						if (sheet.isOpen(DETAIL)) sheet.close();
						else route.replace(SESSION_SETTINGS_OVERVIEW);
						return;
					}
				}
				// A thing from above went while its face showed: its pane asks for its place's Settings, the tab shows its own.
				if (above !== undefined && target.kind === "workspace" && target.workspace === above) {
					route.replace(SESSION_SETTINGS_OVERVIEW);
					return;
				}
				links.open(target, to);
			},
		}),
		[above, links, route, select, session, sheet],
	);
	return (
		<ViewHostProvider value={host}>
			<Stack align="stretch" data-coding-session-settings={page.kind} gap="small">
				{page.kind === "things" ? (
					<WorkspaceSettingsPane
						manage={codingManage({ kind: "workspace", workspace: session })}
						omitKinds={GLOBAL_KINDS}
						workspace={session}
					/>
				) : (
					<>
						<div>
							<Button
								data-coding-session-settings-back=""
								density="compact"
								hierarchy="tertiary"
								iconStart={<ChevronLeftIcon />}
								onClick={() => route.replace(SESSION_SETTINGS_OVERVIEW)}
							>
								{t("settings")}
							</Button>
						</div>
						<ThingDetail detail={page} session={session} />
					</>
				)}
			</Stack>
			{narrow && drawerOpen && drawer !== undefined ? (
				<SettingsDetailSheet heading="content" onClose={sheet.close} title={t("settings")}>
					<div data-coding-session-settings-drawer={drawer.kind}>
						<ThingDetail detail={drawer} session={session} />
					</div>
				</SettingsDetailSheet>
			) : null}
		</ViewHostProvider>
	);
}

/** A thing's Settings face, the same in the tab and the drawer. */
function ThingDetail({ session, detail }: { readonly session: SessionId; readonly detail: SessionSettingsDetail }) {
	const { thing, workspace = session } = detail;
	return (
		<ThingSettingsPane
			manage={codingManage({ kind: "thing", workspace, thing })}
			thing={thing}
			workspace={workspace}
		/>
	);
}
