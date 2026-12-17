// Global Settings fills the main area. Its detail shares the area on desktop and takes it over on a phone.

import { Stack, Tabs } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddIcon,
	FolderIcon,
	LayersIcon,
	RowHeading,
	RowList,
	Share,
	useLinks,
	useMessages,
	ValueRow,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { PluginsSettingsNavigation } from "@earendil-works/p4/v1/web/chrome";
import { WorkspaceSettingsPane } from "@earendil-works/p4/v1/web/things";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { type CodingRoute, codingRoute } from "./app-route.ts";
import { CodingApp } from "./contract.ts";
import styles from "./global-settings.module.css";
import { GlobalSettingsDetailView, selectionOf } from "./global-settings-detail.tsx";
import { GlobalDefaultsRow, GlobalKindRow, GlobalMachinesRow } from "./global-settings-kinds.tsx";
import { GLOBAL_SETTINGS_TABS, type GlobalSettingsDetail, type GlobalSettingsPage } from "./global-settings-route.ts";
import { CodingToolsSettings } from "./loadout-coding-tools.tsx";
import { LoadoutHeader } from "./loadout-header.tsx";
import { KnowledgeRows } from "./loadout-knowledge.tsx";
import { McpSettingsRow } from "./loadout-mcp.tsx";
import { ModelProvidersSettingsRow } from "./loadout-providers.tsx";
import type { LoadoutPage } from "./loadout-route.ts";
import { messages } from "./messages.ts";
import { WorkspaceShelf } from "./session-shelf.tsx";
import { codingManage } from "./settings-route.tsx";

const TAB_TITLE = {
	settings: "settings",
	shelf: "shelf",
	share: "hereShare",
	"this-pi": "globalThisPi",
} as const;

const OVERVIEW: GlobalSettingsPage = { tab: "settings" };

function routeTo(page: GlobalSettingsPage): CodingRoute {
	return page.tab === "settings" && page.detail === undefined
		? { kind: "settings" }
		: { kind: "settings", global: page };
}

/** Global's overview and its addressed side detail. */
export function GlobalSettings({
	workspace,
	route,
}: {
	readonly workspace: WorkspaceId;
	readonly route: ViewRoute<CodingRoute>;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const page = route.value.kind === "settings" ? (route.value.global ?? OVERVIEW) : OVERVIEW;
	const { tab, detail } = page;
	const scroller = useRef<HTMLElement>(null);
	useLayoutEffect(() => {
		if (detail !== undefined) scroller.current?.scrollTo(0, 0);
	}, [detail]);
	const target = { kind: "workspace", workspace } as const;
	const open = (detail: GlobalSettingsDetail) => route.go(routeTo({ tab, detail }));
	const replace = (detail?: GlobalSettingsDetail) => route.replace(routeTo({ tab, detail }));
	const pluginsHref = (piece: readonly string[]) =>
		links.href(target, {
			kind: "app",
			app: CodingApp,
			piece: codingRoute.format(routeTo({ tab: "this-pi", detail: { kind: "plugins", piece } })),
		});
	return (
		<PluginsSettingsNavigation.Provider
			value={{
				href: pluginsHref,
				open: (piece) => route.go(routeTo({ tab: "this-pi", detail: { kind: "plugins", piece } })),
			}}
		>
			<div
				className={styles.frame}
				data-coding-hosted=""
				data-coding-place-settings={workspace}
				data-global-settings=""
			>
				<Tabs.Root
					className={styles.tabs}
					data-detail={detail === undefined ? undefined : ""}
					onValueChange={(value) => {
						const next = GLOBAL_SETTINGS_TABS.find((tab) => tab === value);
						if (next !== undefined && next !== tab) route.go(routeTo({ tab: next }));
					}}
					value={tab}
				>
					<div className={styles.header}>
						<LoadoutHeader Icon={FolderIcon} title={t("globalTitle")} />
						<Tabs.List aria-label={t("globalSettings")}>
							{GLOBAL_SETTINGS_TABS.map((tab) => (
								<Tabs.Tab data-global-tab={tab} key={tab} value={tab}>
									{t(TAB_TITLE[tab])}
								</Tabs.Tab>
							))}
							<Tabs.Indicator />
						</Tabs.List>
					</div>
					<div className={styles.columns}>
						<Tabs.Panel className={styles.overview} data-global-overview={tab} key={tab} value={tab}>
							<Stack align="stretch" gap="small">
								{tab === "settings" ? (
									<SettingsRows detail={detail} onOpen={open} workspace={workspace} />
								) : null}
								{tab === "shelf" ? (
									<WorkspaceShelf
										onOpen={(thing) => open({ kind: "content", thing, piece: [] })}
										workspace={workspace}
									/>
								) : null}
								{tab === "share" ? <Share workspace={workspace} /> : null}
								{tab === "this-pi" ? (
									<>
										<WorkspaceSettingsPane
											manage={codingManage(target)}
											section={{
												kind: "this-pi",
												onOpen: (page) => open({ kind: "this-pi", page }),
												children: (["radius", "backup", "vault"] as const).map((setting) => (
													<GlobalKindRow
														current={detail?.kind === "kind" && detail.setting === setting}
														key={setting}
														onOpen={() => open({ kind: "kind", setting })}
														setting={setting}
														workspace={workspace}
													/>
												)),
											}}
											workspace={workspace}
										/>
										<RowList>
											<ValueRow
												data={{ "data-global-manage": "" }}
												label={t("globalManage")}
												onChoose={() => open({ kind: "this-pi", page: "manage" })}
											/>
										</RowList>
									</>
								) : null}
							</Stack>
						</Tabs.Panel>
						{detail === undefined ? null : (
							<section
								aria-label={t("settings")}
								className={styles.detail}
								data-global-detail={selectionOf(detail)}
								ref={scroller}
							>
								<Stack align="stretch" gap="small">
									<GlobalSettingsDetailView
										backLabel={t(TAB_TITLE[tab])}
										detail={detail}
										open={open}
										replace={replace}
										workspace={workspace}
									/>
								</Stack>
							</section>
						)}
					</div>
				</Tabs.Root>
			</div>
		</PluginsSettingsNavigation.Provider>
	);
}

function SettingsRows({
	workspace,
	detail,
	onOpen,
}: {
	readonly workspace: WorkspaceId;
	readonly detail: GlobalSettingsDetail | undefined;
	readonly onOpen: (detail: GlobalSettingsDetail) => void;
}) {
	const { t } = useMessages(messages);
	const choose = (page: LoadoutPage) => onOpen({ kind: "settings", page });
	const selection = selectionOf(detail);
	const current = (kind: string) => selection === kind;
	return (
		<>
			<SettingsGroup title={t("settingsThinksWith")}>
				<GlobalDefaultsRow
					current={current("defaults")}
					onOpen={() => onOpen({ kind: "kind", setting: "defaults" })}
					workspace={workspace}
				/>
				<ModelProvidersSettingsRow
					agents="new"
					current={current("providers")}
					onOpen={() => choose({ kind: "providers" })}
					workspace={workspace}
				/>
			</SettingsGroup>
			<SettingsGroup title={t("loadoutCanUse")}>
				<CodingToolsSettings
					current={current("coding-tools")}
					onOpen={() => choose({ kind: "coding-tools" })}
					workspace={workspace}
				/>
				<McpSettingsRow current={current("mcp")} onChoose={() => choose({ kind: "mcp" })} workspace={workspace} />
				<GlobalKindRow
					current={current("subagents")}
					onOpen={() => onOpen({ kind: "kind", setting: "subagents" })}
					setting="subagents"
					workspace={workspace}
				/>
			</SettingsGroup>
			<SettingsGroup title={t("settingsKnows")}>
				<KnowledgeRows current={selection} onOpen={(kind) => choose({ kind })} workspace={workspace} />
			</SettingsGroup>
			<SettingsGroup title={t("settingsWorksOn")}>
				<GlobalMachinesRow
					current={current("machines")}
					onOpen={() => onOpen({ kind: "machines" })}
					workspace={workspace}
				/>
				<GlobalKindRow
					current={current("port-forwards")}
					onOpen={() => onOpen({ kind: "kind", setting: "port-forwards" })}
					setting="port-forwards"
					workspace={workspace}
				/>
			</SettingsGroup>
			<RowList>
				<ValueRow
					data={{ "data-global-all-things": "", "data-current": current("things") ? "" : undefined }}
					Icon={LayersIcon}
					label={t("settingsThings")}
					onChoose={() => choose({ kind: "things" })}
				/>
				<ActionRow
					data={{ "data-global-new": "" }}
					Icon={AddIcon}
					label={t("settingsNewHere")}
					onChoose={() => onOpen({ kind: "new", page: { kind: "make", scope: "things" } })}
				/>
			</RowList>
		</>
	);
}

function SettingsGroup({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section aria-label={title}>
			<RowHeading>{title}</RowHeading>
			<RowList>{children}</RowList>
		</section>
	);
}
