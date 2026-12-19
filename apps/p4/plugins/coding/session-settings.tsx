// Session Settings lists the session's things, with details in the tab or in a drawer on phones.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { KindName, SessionId } from "@earendil-works/p4/v1";
import { BackupKind } from "@earendil-works/p4/v1/backup";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import { VaultSettingsKind } from "@earendil-works/p4/v1/secrets";
import {
	ChevronLeftIcon,
	SettingsIcon,
	Share,
	useLinks,
	useMessages,
	useNarrowViewport,
	useSheet,
	type ViewHost,
	ViewHostProvider,
} from "@earendil-works/p4/v1/web";
import { SettingsDetailSheet, ThingSettingsPane, WorkspaceSettingsPane } from "@earendil-works/p4/v1/web/things";
import { type SidePartProps, sidePart } from "@earendil-works/p4/v1/web/transcript";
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
				links.open(target, to);
			},
		}),
		[links, route, select, session, sheet],
	);
	return (
		<ViewHostProvider value={host}>
			<Stack align="stretch" data-coding-session-settings={page.kind} gap="small">
				{page.kind === "things" ? (
					<WorkspaceSettingsPane
						manage={codingManage({ kind: "workspace", workspace: session })}
						omitKinds={GLOBAL_KINDS}
						page={{
							kind: "things",
							title: t("sessionSettings"),
							share: () => select({ kind: "share" }),
							manage: () => select({ kind: "manage" }),
						}}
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
						<SettingsDetail detail={page} session={session} />
					</>
				)}
			</Stack>
			{narrow && drawerOpen && drawer !== undefined ? (
				<SettingsDetailSheet
					heading={drawer.kind === "share" ? undefined : "content"}
					onClose={sheet.close}
					title={t(
						drawer.kind === "share"
							? "sessionSettingsShare"
							: drawer.kind === "manage"
								? "sessionSettingsManage"
								: "settings",
					)}
				>
					<div data-coding-session-settings-drawer={drawer.kind}>
						<SettingsDetail detail={drawer} inSheet session={session} />
					</div>
				</SettingsDetailSheet>
			) : null}
		</ViewHostProvider>
	);
}

/** The same settings controls inside the tab and the drawer. */
function SettingsDetail({
	detail,
	inSheet = false,
	session,
}: {
	readonly detail: SessionSettingsDetail;
	readonly inSheet?: boolean;
	readonly session: SessionId;
}) {
	switch (detail.kind) {
		case "share":
			return <Share inSheet={inSheet} workspace={session} />;
		case "thing":
			return (
				<ThingSettingsPane
					manage={codingManage({ kind: "thing", workspace: session, thing: detail.thing })}
					thing={detail.thing}
					workspace={session}
				/>
			);
		case "manage":
			return (
				<WorkspaceSettingsPane
					manage={codingManage({ kind: "workspace", workspace: session })}
					omitKinds={GLOBAL_KINDS}
					page={{ kind: "manage" }}
					workspace={session}
				/>
			);
	}
}
