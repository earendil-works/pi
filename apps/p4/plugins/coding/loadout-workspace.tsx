// The session's general settings and its complete list of built-in and plugin-provided things.

import type { KindName, SessionId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { BackupKind } from "@earendil-works/p4/v1/backup";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import { VaultSettingsKind } from "@earendil-works/p4/v1/secrets";
import {
	AddIcon,
	GroupIcon,
	LayersIcon,
	RowHeading,
	RowList,
	SettingsIcon,
	Share,
	useLinks,
	useMessages,
	ValueRow,
	type ViewHost,
	ViewHostProvider,
	VisibilityOffIcon,
} from "@earendil-works/p4/v1/web";
import type { Added, ListKind } from "@earendil-works/p4/v1/web/kit";
import { AddThingPane, ThingSettingsPane, WorkspaceSettingsPane } from "@earendil-works/p4/v1/web/things";
import { useMemo } from "react";
import { LoadoutBack, LoadoutHeader } from "./loadout-header.tsx";
import { messages } from "./messages.ts";
import { codingManage } from "./settings-route.tsx";

/** Pi-wide settings that belong on Global's face. */
const GLOBAL_SETTINGS: ReadonlySet<KindName> = new Set([BackupKind.name, VaultSettingsKind.name, RadiusAccount.name]);

type WorkspacePage =
	| { readonly kind: "things" | "disabled" | "share" | "manage" }
	| { readonly kind: "thing"; readonly thing: ThingId };

/** Entry points to the settings that belong to the session itself, including arbitrary plugin kinds. */
export function SessionWorkspaceRows({ onOpen }: { readonly onOpen: (page: WorkspacePage) => void }) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowHeading>{t("settingsControls")}</RowHeading>
			<RowList>
				<ValueRow
					data={{ "data-session-settings-share": "" }}
					Icon={GroupIcon}
					label={t("hereShare")}
					onChoose={() => onOpen({ kind: "share" })}
				/>
				<ValueRow
					data={{ "data-session-settings-manage": "" }}
					Icon={SettingsIcon}
					label={t("settingsManageSession")}
					onChoose={() => onOpen({ kind: "manage" })}
				/>
			</RowList>
		</>
	);
}

/** A session workspace section, or the real settings of a thing as seen from this session. */
export function SessionWorkspaceScreen({
	session,
	page,
	onBack,
	onOpen,
	onNew,
}: {
	readonly session: SessionId;
	readonly page: WorkspacePage;
	readonly onBack: () => void;
	readonly onOpen: (page: WorkspacePage) => void;
	readonly onNew: () => void;
}) {
	const { t } = useMessages(messages);
	const outer = useLinks();
	const host = useMemo<ViewHost>(
		() => ({
			open: (target, to) => {
				if (target.workspace !== session || to?.kind !== "settings") {
					outer.open(target, to);
				} else if (target.kind === "thing") {
					onOpen({ kind: "thing", thing: target.thing });
				} else if (target.kind === "workspace") {
					onOpen({ kind: "things" });
				} else {
					outer.open(target, to);
				}
			},
		}),
		[outer, session, onOpen],
	);
	const workspace = { kind: "workspace", workspace: session } as const;
	const content = (() => {
		switch (page.kind) {
			case "things":
				return (
					<>
						<LoadoutHeader
							Icon={LayersIcon}
							backLabel={t("settingsManageSession")}
							onBack={onBack}
							title={t("settingsThings")}
						/>
						<WorkspaceSettingsPane
							omitKinds={GLOBAL_SETTINGS}
							manage={codingManage(workspace)}
							section={{ kind: "things", onNew, onDisabled: () => onOpen({ kind: "disabled" }) }}
							workspace={session}
						/>
					</>
				);
			case "disabled":
				return (
					<>
						<LoadoutHeader
							Icon={VisibilityOffIcon}
							backLabel={t("settingsThings")}
							onBack={onBack}
							title={t("hiddenHere")}
						/>
						<WorkspaceSettingsPane
							omitKinds={GLOBAL_SETTINGS}
							manage={codingManage(workspace)}
							section={{ kind: "disabled" }}
							workspace={session}
						/>
					</>
				);
			case "share":
				return (
					<>
						<LoadoutHeader Icon={GroupIcon} backLabel={t("settings")} onBack={onBack} title={t("hereShare")} />
						<Share workspace={session} />
					</>
				);
			case "manage":
				return (
					<>
						<LoadoutBack label={t("settings")} onBack={onBack} />
						<WorkspaceSettingsPane
							manage={codingManage(workspace)}
							section={{ kind: "manage" }}
							workspace={session}
						/>
						<RowList>
							<ValueRow
								data={{ "data-session-settings-things": "" }}
								Icon={LayersIcon}
								label={t("settingsThings")}
								onChoose={() => onOpen({ kind: "things" })}
							/>
						</RowList>
					</>
				);
			case "thing": {
				const target = { kind: "thing", workspace: session, thing: page.thing } as const;
				return (
					<ThingSettingsPane
						back={<LoadoutBack label={t("settingsThings")} onBack={onBack} />}
						manage={codingManage(target)}
						omitKinds={GLOBAL_SETTINGS}
						thing={page.thing}
						workspace={session}
					/>
				);
			}
		}
	})();
	return <ViewHostProvider value={host}>{content}</ViewHostProvider>;
}

/** All the existing New here offers and their forms, using the session pane's address. */
export function SettingsMakeScreen({
	workspace,
	filter,
	chosen,
	group,
	backLabel,
	stepBackLabel,
	onBack,
	onAdded,
	onChoose,
	onGroup,
}: {
	readonly workspace: WorkspaceId;
	readonly filter?: ListKind;
	readonly chosen?: KindName;
	readonly group?: KindName;
	readonly backLabel: string;
	readonly stepBackLabel: string;
	readonly onBack: () => void;
	readonly onAdded: (added: Added) => void;
	readonly onChoose: (kind: KindName) => void;
	readonly onGroup: (name: KindName) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			{chosen === undefined && group === undefined ? (
				<LoadoutHeader Icon={AddIcon} backLabel={backLabel} onBack={onBack} title={t("settingsNewHere")} />
			) : null}
			<AddThingPane
				backLabel={stepBackLabel}
				chosen={chosen}
				group={group}
				kind={filter}
				onAdded={onAdded}
				onBack={onBack}
				onChoose={onChoose}
				onGroup={onGroup}
				workspace={workspace}
			/>
		</>
	);
}
