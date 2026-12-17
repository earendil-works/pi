// The right-hand Global Settings screen, with the same settings parts used in Session Settings.

import type { KindName, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { messages as ports } from "@earendil-works/p4/v1/ports";
import { ModelProviderV5, messages as providers } from "@earendil-works/p4/v1/providers";
import { messages as tools } from "@earendil-works/p4/v1/tools";
import {
	BuildIcon,
	ErrorLine,
	GroupIcon,
	HostedView,
	LanIcon,
	LayersIcon,
	LinkIcon,
	NotAvailable,
	PersonIcon,
	RowList,
	SettingsIcon,
	useLinks,
	useMessages,
	useNames,
	ValueRow,
	type ViewHost,
	ViewHostProvider,
} from "@earendil-works/p4/v1/web";
import { PluginsSettingsPane } from "@earendil-works/p4/v1/web/chrome";
import { type ListKind, useViewOrder } from "@earendil-works/p4/v1/web/kit";
import { ThingSettingsPane, WorkspaceSettingsPane } from "@earendil-works/p4/v1/web/things";
import { useMemo } from "react";
import { GLOBAL_KINDS, GlobalKindScreen, GlobalMachines } from "./global-settings-kinds.tsx";
import type { GlobalSettingsDetail, GlobalSettingsTab } from "./global-settings-route.ts";
import { CodingToolsSettings } from "./loadout-coding-tools.tsx";
import { PortForwardSettingsScreen } from "./loadout-forwards.tsx";
import { LoadoutBack, LoadoutHeader } from "./loadout-header.tsx";
import { KnowledgeScreen } from "./loadout-knowledge.tsx";
import { McpFilesDetail, McpServerDetail, McpSettingsList } from "./loadout-mcp.tsx";
import { McpSettingsMake } from "./loadout-mcp-make.tsx";
import { ModelProviderSettingsScreen, ModelProvidersSettingsScreen } from "./loadout-providers.tsx";
import type { LoadoutPage } from "./loadout-route.ts";
import { SettingsMakeScreen } from "./loadout-workspace.tsx";
import { messages } from "./messages.ts";
import { codingManage } from "./settings-route.tsx";

type Props = {
	readonly workspace: WorkspaceId;
	readonly detail: GlobalSettingsDetail;
	readonly tab: GlobalSettingsTab;
	readonly backLabel: string;
	readonly open: (detail: GlobalSettingsDetail) => void;
	readonly replace: (detail?: GlobalSettingsDetail) => void;
};

/** The overview row that owns a detail, including when a child of that row's page is open. */
export function selectionOf(detail: GlobalSettingsDetail | undefined): string | undefined {
	if (detail === undefined) return undefined;
	switch (detail.kind) {
		case "kind":
			return detail.setting;
		case "manage-thing":
			return detail.from;
		case "machine":
			return "machines";
		case "this-pi":
			return detail.page;
		case "settings": {
			const { page } = detail;
			switch (page.kind) {
				case "provider":
				case "provider-section":
					return "providers";
				case "mcp-server":
				case "mcp-tools":
				case "mcp-files":
				case "mcp-new":
					return "mcp";
				case "port-forward":
					return "port-forwards";
				case "knowledge-thing":
				case "knowledge-make":
					return page.category;
				case "thing":
				case "disabled":
					return "things";
				case "make":
					return page.scope;
				default:
					return page.kind;
			}
		}
		default:
			return detail.kind;
	}
}

/** Draws particulars using the standard kind, account and directory components. */
export function GlobalSettingsDetailView({ workspace, detail, tab, backLabel, open, replace }: Props) {
	const { t } = useMessages(messages);
	const names = useNames();
	const accountWorkspace = { kind: "workspace", workspace } as const;
	const manage = codingManage(accountWorkspace);
	const back = () => replace();
	switch (detail.kind) {
		case "kind": {
			const { setting } = detail;
			if (detail.make) {
				const kind = GLOBAL_KINDS[setting];
				const goBack = () => replace({ kind: "kind", setting });
				return (
					<SettingsMakeScreen
						backLabel={backLabel}
						chosen={kind.name}
						filter={kind}
						onAdded={goBack}
						onBack={goBack}
						onChoose={() => {}}
						onGroup={() => {}}
						stepBackLabel={names.kind(kind.name)}
						workspace={workspace}
					/>
				);
			}
			return (
				<GlobalKindScreen
					backLabel={backLabel}
					onBack={back}
					onForward={(machine, forward) =>
						open({ kind: "settings", page: { kind: "port-forward", machine, forward } })
					}
					onMake={() => open({ kind: "kind", setting, make: true })}
					onManage={(thing) => open({ kind: "manage-thing", from: setting, thing })}
					setting={setting}
					unavailable={(thing) => (
						<ThingDetail backLabel={backLabel} onBack={back} thing={thing} workspace={workspace} />
					)}
					workspace={workspace}
				/>
			);
		}
		case "manage-thing": {
			const setting = detail.from;
			return (
				<ThingDetail
					backLabel={names.kind(GLOBAL_KINDS[setting].name)}
					onBack={() => replace({ kind: "kind", setting })}
					thing={detail.thing}
					workspace={workspace}
				/>
			);
		}
		case "machines":
			return (
				<GlobalMachines
					backLabel={backLabel}
					onBack={back}
					onOpen={(thing) => open({ kind: "machine", thing })}
					workspace={workspace}
				/>
			);
		case "machine":
			return (
				<ThingDetail
					backLabel={t("globalMachines")}
					onBack={() => replace({ kind: "machines" })}
					thing={detail.thing}
					workspace={workspace}
				/>
			);
		case "settings":
			return (
				<SettingsDetail
					backLabel={backLabel}
					open={open}
					page={detail.page}
					replace={replace}
					tab={tab}
					workspace={workspace}
				/>
			);
		case "new":
			return (
				<GlobalMake
					onClose={back}
					onOpen={(page) =>
						page.kind === "make" ? open({ kind: "new", page }) : open({ kind: "settings", page })
					}
					onUp={(page) => replace(page.kind === "make" ? { kind: "new", page } : { kind: "settings", page })}
					page={detail.page}
					workspace={workspace}
				/>
			);
		case "this-pi": {
			const page = detail.page;
			const info = PI_DETAIL[page];
			const section =
				page === "manage" ? ({ kind: "manage", hideTitle: true } as const) : ({ kind: "directory", page } as const);
			return (
				<>
					<LoadoutHeader backLabel={backLabel} Icon={info.Icon} onBack={back} title={t(info.title)} />
					<WorkspaceSettingsPane manage={manage} section={section} workspace={workspace} />
					{page === "manage" ? (
						<RowList>
							<ValueRow
								data={{ "data-global-all-things": "" }}
								Icon={LayersIcon}
								label={t("settingsThings")}
								onChoose={() => open({ kind: "settings", page: { kind: "things" } })}
							/>
						</RowList>
					) : null}
				</>
			);
		}
		case "plugins":
			return (
				<>
					{detail.piece.length === 0 || detail.piece[0] === "policy" ? (
						<LoadoutBack label={backLabel} onBack={back} />
					) : null}
					<PluginsSettingsPane
						onPiece={(piece, move) => (move === "push" ? open : replace)({ kind: "plugins", piece })}
						piece={detail.piece}
					/>
				</>
			);
		case "content":
			return (
				<ShelfContent
					back={back}
					backLabel={backLabel}
					onPiece={(piece, move) => (move === "push" ? open : replace)({ ...detail, piece })}
					piece={detail.piece}
					thing={detail.thing}
					workspace={workspace}
				/>
			);
	}
}

const PI_DETAIL = {
	people: { title: "globalPeople", Icon: PersonIcon },
	groups: { title: "globalGroups", Icon: GroupIcon },
	"invite-links": { title: "globalInviteLinks", Icon: LinkIcon },
	manage: { title: "globalManage", Icon: SettingsIcon },
} as const;

function SettingsDetail({
	workspace,
	page,
	tab,
	backLabel,
	open,
	replace,
}: Omit<Props, "detail"> & { readonly page: LoadoutPage }) {
	const { t } = useMessages(messages);
	const { t: toolsText } = useMessages(tools);
	const { t: providerText } = useMessages(providers);
	const { t: portText } = useMessages(ports);
	const back = () => replace();
	const choose = (page: LoadoutPage) => open({ kind: "settings", page });
	const up = (page: LoadoutPage) => replace({ kind: "settings", page });
	const mcp = () => up({ kind: "mcp" });
	switch (page.kind) {
		case "coding-tools":
			return (
				<>
					<LoadoutHeader
						backLabel={backLabel}
						Icon={BuildIcon}
						onBack={back}
						subtitle={toolsText("toolsNote")}
						title={toolsText("kindTitle")}
					/>
					<CodingToolsSettings showDisabledHere={false} workspace={workspace} />
				</>
			);
		case "providers":
			return (
				<ModelProvidersSettingsScreen
					agents="new"
					backLabel={backLabel}
					onBack={back}
					onNew={() => choose({ kind: "make", scope: "providers" })}
					onProvider={(thing) => choose({ kind: "provider", thing })}
					workspace={workspace}
				/>
			);
		case "provider":
		case "provider-section":
			return (
				<ModelProviderSettingsScreen
					agents="new"
					backLabel={providerText("modelProviders")}
					onBack={() =>
						up(page.kind === "provider" ? { kind: "providers" } : { kind: "provider", thing: page.thing })
					}
					onSection={(section) => choose({ kind: "provider-section", thing: page.thing, section })}
					section={page.kind === "provider-section" ? page.section : undefined}
					thing={page.thing}
					workspace={workspace}
				/>
			);
		case "mcp":
			return (
				<>
					<LoadoutHeader
						backLabel={backLabel}
						Icon={LanIcon}
						onBack={back}
						subtitle={t("loadoutMcpNote")}
						title={t("loadoutMcp")}
					/>
					<McpSettingsList
						onFiles={() => choose({ kind: "mcp-files" })}
						onNew={() => choose({ kind: "mcp-new" })}
						onServer={(thing) => choose({ kind: "mcp-server", thing })}
						openRows
						workspace={workspace}
					/>
				</>
			);
		case "mcp-new":
			return (
				<>
					<LoadoutHeader backLabel={t("loadoutMcp")} Icon={LanIcon} onBack={mcp} title={t("loadoutMcpNewTitle")} />
					<McpSettingsMake onMade={mcp} workspace={workspace} />
				</>
			);
		case "mcp-files":
			return <McpFilesDetail onBack={mcp} workspace={workspace} />;
		case "port-forward":
			return (
				<PortForwardSettingsScreen
					backLabel={portText("kindTitle")}
					forward={page.forward}
					machine={page.machine}
					onBack={() => replace({ kind: "kind", setting: "port-forwards" })}
					workspace={workspace}
				/>
			);
		case "mcp-server":
		case "mcp-tools":
			return (
				<McpServerDetail
					onBack={page.kind === "mcp-server" ? mcp : () => up({ kind: "mcp-server", thing: page.thing })}
					screen={
						page.kind === "mcp-tools"
							? { kind: "tools" }
							: {
									kind: "server",
									onTools: () => choose({ kind: "mcp-tools", thing: page.thing }),
								}
					}
					thing={page.thing}
					workspace={workspace}
				/>
			);
		case "instructions":
		case "agents-files":
		case "skills":
		case "templates":
			return (
				<KnowledgeScreen
					backLabel={backLabel}
					onBack={back}
					onMade={up}
					onOpen={choose}
					page={page}
					workspace={workspace}
				/>
			);
		case "knowledge-thing":
		case "knowledge-make":
			return (
				<KnowledgeScreen
					onBack={() => up({ kind: page.category })}
					onMade={up}
					onOpen={choose}
					page={page}
					workspace={workspace}
				/>
			);
		case "things":
		case "disabled":
		case "thing":
			return (
				<AllThings
					backLabel={tab === "this-pi" ? t("globalManage") : backLabel}
					onBack={tab === "this-pi" ? () => replace({ kind: "this-pi", page: "manage" }) : back}
					onOpen={choose}
					onUp={up}
					page={page}
					workspace={workspace}
				/>
			);
		case "make":
			return <GlobalMake onOpen={choose} onUp={up} page={page} workspace={workspace} />;
		default:
			return <NotAvailable />;
	}
}

const NO_OMISSIONS: ReadonlySet<KindName> = new Set();

function ThingDetail({
	workspace,
	thing,
	onBack,
	backLabel,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly onBack: () => void;
	readonly backLabel: string;
}) {
	return (
		<ThingSettingsPane
			back={<LoadoutBack label={backLabel} onBack={onBack} />}
			manage={codingManage({ kind: "thing", thing, workspace })}
			omitKinds={NO_OMISSIONS}
			thing={thing}
			workspace={workspace}
		/>
	);
}

function AllThings({
	workspace,
	page,
	onBack,
	onOpen,
	onUp,
	backLabel,
}: {
	readonly workspace: WorkspaceId;
	readonly page: LoadoutPage;
	readonly onBack: () => void;
	readonly onOpen: (page: LoadoutPage) => void;
	readonly onUp: (page: LoadoutPage) => void;
	readonly backLabel: string;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const host = useMemo<ViewHost>(
		() => ({
			open: (target, to) => {
				if (to?.kind === "settings" && target.workspace === workspace && target.kind === "thing") {
					onOpen({ kind: "thing", thing: target.thing });
				} else if (to?.kind === "settings" && target.workspace === workspace && target.kind === "workspace") {
					onUp({ kind: "things" });
				} else links.open(target, to);
			},
		}),
		[links, onOpen, onUp, workspace],
	);
	const up = () => onUp({ kind: "things" });
	return (
		<ViewHostProvider value={host}>
			{page.kind === "thing" ? (
				<ThingDetail backLabel={t("settingsThings")} onBack={up} thing={page.thing} workspace={workspace} />
			) : (
				<>
					<LoadoutHeader
						backLabel={page.kind === "disabled" ? t("settingsThings") : backLabel}
						Icon={LayersIcon}
						onBack={page.kind === "disabled" ? up : onBack}
						title={t(page.kind === "disabled" ? "hiddenHere" : "settingsThings")}
					/>
					<WorkspaceSettingsPane
						manage={codingManage({ kind: "workspace", workspace })}
						section={
							page.kind === "disabled"
								? { kind: "disabled" }
								: {
										kind: "things",
										onDisabled: () => onOpen({ kind: "disabled" }),
										onNew: () => onOpen({ kind: "make", scope: "things" }),
									}
						}
						workspace={workspace}
					/>
				</>
			)}
		</ViewHostProvider>
	);
}

function GlobalMake({
	workspace,
	page,
	onOpen,
	onUp,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly page: Extract<LoadoutPage, { readonly kind: "make" }>;
	readonly onOpen: (page: LoadoutPage) => void;
	readonly onUp: (page: LoadoutPage) => void;
	readonly onClose?: () => void;
}) {
	const { t } = useMessages(messages);
	const { t: providersText } = useMessages(providers);
	const links = useLinks();
	const back = { kind: page.scope } as const;
	const filter: ListKind | undefined = page.scope === "providers" ? ModelProviderV5 : undefined;
	return (
		<SettingsMakeScreen
			backLabel={
				page.scope === "providers"
					? providersText("modelProviders")
					: page.scope === "things" && onClose === undefined
						? t("settingsThings")
						: t("settings")
			}
			chosen={page.chosen}
			filter={filter}
			group={page.group}
			onAdded={(added) => {
				if (added.kind === "workspace") links.open(added);
				else
					onUp(
						page.scope === "providers"
							? { kind: "provider", thing: added.thing }
							: { kind: "thing", thing: added.thing },
					);
			}}
			onBack={() => {
				if (page.chosen !== undefined) onUp({ kind: "make", scope: page.scope, group: page.group });
				else if (page.group !== undefined) onUp({ kind: "make", scope: page.scope });
				else if (onClose !== undefined) onClose();
				else onUp(back);
			}}
			onChoose={(chosen) => onOpen({ ...page, chosen })}
			onGroup={(group) => onOpen({ ...page, group })}
			stepBackLabel={t("settingsNewHere")}
			workspace={workspace}
		/>
	);
}

function ShelfContent({
	workspace,
	thing,
	piece,
	back,
	backLabel,
	onPiece,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly piece: readonly string[];
	readonly back: () => void;
	readonly backLabel: string;
	readonly onPiece: (piece: readonly string[], move: "push" | "replace") => void;
}) {
	const target = { kind: "thing" as const, workspace, thing };
	const shown = useViewOrder(target, { where: "tab" });
	return (
		<>
			<LoadoutBack label={backLabel} onBack={back} />
			{shown.kind === "view" ? (
				<HostedView onPiece={onPiece} piece={piece} target={target} view={shown.shown.entry.id} />
			) : shown.kind === "failed" ? (
				<ErrorLine text={shown.error} />
			) : shown.kind === "loading" ? null : (
				<NotAvailable />
			)}
		</>
	);
}
