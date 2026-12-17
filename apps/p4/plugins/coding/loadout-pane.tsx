// The session's Settings side view, with a summary and one detail at a time.

import { Stack } from "@earendil-works/elanor-react";
import { PortsKind, messages as portMessages } from "@earendil-works/p4/v1/ports";
import { ModelProviderV5, messages as providerMessages } from "@earendil-works/p4/v1/providers";
import { SubagentToolsKind, messages as subagentMessages } from "@earendil-works/p4/v1/subagents";
import { messages as toolsMessages } from "@earendil-works/p4/v1/tools";
import {
	BuildIcon,
	LanIcon,
	RowHeading,
	RowList,
	SettingsIcon,
	useLinks,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { type SidePartProps, sidePart } from "@earendil-works/p4/v1/web/transcript";
import { SessionSettingsPart } from "./contract.web.ts";
import { CodingToolsSettings } from "./loadout-coding-tools.tsx";
import { PortForwardSettingsScreen, PortForwardsSettingsRow, PortForwardsSettingsScreen } from "./loadout-forwards.tsx";
import { LoadoutHeader } from "./loadout-header.tsx";
import { KnowledgeRows, KnowledgeScreen } from "./loadout-knowledge.tsx";
import { LocationSettingsRow, LocationSettingsScreen } from "./loadout-location.tsx";
import { McpFilesDetail, McpServerDetail, McpSettingsList, McpSettingsRow } from "./loadout-mcp.tsx";
import { McpSettingsMake } from "./loadout-mcp-make.tsx";
import { ModelSettingsRow, ModelSettingsScreen } from "./loadout-model.tsx";
import {
	ModelProviderSettingsScreen,
	ModelProvidersSettingsRow,
	ModelProvidersSettingsScreen,
} from "./loadout-providers.tsx";
import { type LoadoutPage, loadoutRoute } from "./loadout-route.ts";
import { SubagentsSettingsRow, SubagentsSettingsScreen } from "./loadout-subagents.tsx";
import { SessionWorkspaceRows, SessionWorkspaceScreen, SettingsMakeScreen } from "./loadout-workspace.tsx";
import { messages } from "./messages.ts";

/** All levels of Session Settings remain in the same side tab. */
function LoadoutPane(props: SidePartProps<LoadoutPage>) {
	return (
		<Stack align="stretch" data-coding-loadout={props.route.value.kind} gap="small">
			<LoadoutScreen {...props} />
		</Stack>
	);
}

/** The addressed screen and its parent navigation. */
function LoadoutScreen({ session, route }: SidePartProps<LoadoutPage>) {
	const { t } = useMessages(messages);
	const { t: toolsText } = useMessages(toolsMessages);
	const { t: ports } = useMessages(portMessages);
	const { t: providers } = useMessages(providerMessages);
	const { t: subagents } = useMessages(subagentMessages);
	const links = useLinks();
	const overview = () => route.replace({ kind: "overview" });
	const returnToMcp = () => route.replace({ kind: "mcp" });
	const toPorts = () => route.replace({ kind: "port-forwards" });
	const toProviders = () => route.replace({ kind: "providers" });
	const page = route.value;
	const settings = t("settings");
	switch (page.kind) {
		case "overview":
			return (
				<>
					<RowHeading>{t("settingsThinksWith")}</RowHeading>
					<RowList>
						<ModelSettingsRow onOpen={() => route.go({ kind: "model" })} session={session} />
						<ModelProvidersSettingsRow onOpen={() => route.go({ kind: "providers" })} workspace={session} />
					</RowList>
					<RowHeading>{t("loadoutCanUse")}</RowHeading>
					<RowList>
						<CodingToolsSettings onOpen={() => route.go({ kind: "coding-tools" })} workspace={session} />
						<McpSettingsRow onChoose={() => route.go({ kind: "mcp" })} session={session} workspace={session} />
						<SubagentsSettingsRow onOpen={() => route.go({ kind: "subagents" })} session={session} />
					</RowList>
					<RowHeading>{t("settingsKnows")}</RowHeading>
					<RowList>
						<KnowledgeRows onOpen={(kind) => route.go({ kind })} session={session} workspace={session} />
					</RowList>
					<RowHeading>{t("settingsWorksOn")}</RowHeading>
					<RowList>
						<LocationSettingsRow onOpen={() => route.go({ kind: "location" })} session={session} />
						<PortForwardsSettingsRow onOpen={() => route.go({ kind: "port-forwards" })} session={session} />
					</RowList>
					<SessionWorkspaceRows onOpen={route.go} />
				</>
			);
		case "model":
			return <ModelSettingsScreen backLabel={settings} onBack={overview} session={session} />;
		case "providers":
			return (
				<ModelProvidersSettingsScreen
					backLabel={settings}
					onBack={overview}
					onNew={() => route.go({ kind: "make", scope: "providers" })}
					onProvider={(thing) => route.go({ kind: "provider", thing })}
					workspace={session}
				/>
			);
		case "provider":
		case "provider-section":
			return (
				<ModelProviderSettingsScreen
					backLabel={providers("modelProviders")}
					onBack={
						page.kind === "provider" ? toProviders : () => route.replace({ kind: "provider", thing: page.thing })
					}
					onSection={(section) => route.go({ kind: "provider-section", thing: page.thing, section })}
					section={page.kind === "provider-section" ? page.section : undefined}
					workspace={session}
					thing={page.thing}
				/>
			);
		case "subagents":
			return (
				<SubagentsSettingsScreen
					backLabel={settings}
					onBack={overview}
					onMake={() => route.go({ kind: "make", scope: "subagents", chosen: SubagentToolsKind.name })}
					session={session}
				/>
			);
		case "location":
			return <LocationSettingsScreen backLabel={settings} onBack={overview} session={session} />;
		case "port-forwards":
			return (
				<PortForwardsSettingsScreen
					backLabel={settings}
					onBack={overview}
					onForward={(machine, forward) => route.go({ kind: "port-forward", machine, forward })}
					onMake={() => route.go({ kind: "make", scope: "port-forwards", chosen: PortsKind.name })}
					session={session}
				/>
			);
		case "port-forward":
			return (
				<PortForwardSettingsScreen
					backLabel={ports("kindTitle")}
					forward={page.forward}
					machine={page.machine}
					onBack={toPorts}
					session={session}
				/>
			);
		case "instructions":
		case "agents-files":
		case "skills":
		case "templates":
			return (
				<KnowledgeScreen
					onBack={overview}
					onMade={route.replace}
					onOpen={route.go}
					page={{ kind: page.kind }}
					workspace={session}
				/>
			);
		case "knowledge-thing":
		case "knowledge-make":
			return (
				<KnowledgeScreen
					onBack={() =>
						route.replace(
							page.kind === "knowledge-make" && page.category === "instructions" && page.overrides !== undefined
								? { kind: "knowledge-thing", category: page.category, thing: page.overrides }
								: { kind: page.category },
						)
					}
					onMade={route.replace}
					onOpen={route.go}
					page={page}
					workspace={session}
				/>
			);
		case "disabled":
		case "things":
		case "share":
		case "manage":
		case "thing": {
			const parent =
				page.kind === "thing" || page.kind === "disabled"
					? "things"
					: page.kind === "things"
						? "manage"
						: "overview";
			return (
				<SessionWorkspaceScreen
					onBack={() => route.replace({ kind: parent })}
					onNew={() => route.go({ kind: "make", scope: "things" })}
					onOpen={route.go}
					page={page.kind === "thing" ? { kind: page.kind, thing: page.thing } : { kind: page.kind }}
					session={session}
				/>
			);
		}
		case "make": {
			const scope = {
				things: { label: t("settingsThings"), filter: undefined },
				providers: { label: providers("modelProviders"), filter: ModelProviderV5 },
				"port-forwards": { label: ports("kindTitle"), filter: PortsKind },
				subagents: { label: subagents("kindTitle"), filter: SubagentToolsKind },
			}[page.scope];
			const back =
				page.chosen !== undefined && (page.scope === "things" || page.scope === "providers")
					? { ...page, chosen: undefined }
					: ({ kind: page.scope } as const);
			return (
				<SettingsMakeScreen
					backLabel={scope.label}
					chosen={page.chosen}
					filter={scope.filter}
					group={page.group}
					onAdded={(added) => {
						if (added.kind === "workspace") links.replace(added);
						else if (page.scope === "things") route.replace({ kind: "thing", thing: added.thing });
						else if (page.scope === "providers") route.replace({ kind: "provider", thing: added.thing });
						else route.replace({ kind: page.scope });
					}}
					onBack={() =>
						route.replace(
							page.group !== undefined && page.chosen === undefined ? { kind: "make", scope: page.scope } : back,
						)
					}
					onChoose={(chosen) => route.go({ ...page, chosen })}
					onGroup={(group) => route.go({ ...page, group })}
					workspace={session}
					stepBackLabel={
						page.scope === "things" || page.scope === "providers" ? t("settingsNewHere") : scope.label
					}
				/>
			);
		}
		case "coding-tools":
			return (
				<>
					<LoadoutHeader
						Icon={BuildIcon}
						backLabel={t("settings")}
						onBack={overview}
						subtitle={toolsText("toolsNote")}
						title={toolsText("kindTitle")}
					/>
					<CodingToolsSettings workspace={session} />
				</>
			);
		case "mcp":
			return (
				<>
					<LoadoutHeader
						Icon={LanIcon}
						backLabel={t("settings")}
						onBack={overview}
						subtitle={t("loadoutMcpNote")}
						title={t("loadoutMcp")}
					/>
					<McpSettingsList
						onFiles={() => route.go({ kind: "mcp-files" })}
						onNew={() => route.go({ kind: "mcp-new" })}
						onServer={(thing) => route.go({ kind: "mcp-server", thing })}
						workspace={session}
					/>
				</>
			);
		case "mcp-new":
			return (
				<>
					<LoadoutHeader
						Icon={LanIcon}
						backLabel={t("loadoutMcp")}
						onBack={returnToMcp}
						title={t("loadoutMcpNewTitle")}
					/>
					<McpSettingsMake key={session} onMade={returnToMcp} workspace={session} />
				</>
			);
		case "mcp-server":
			return (
				<McpServerDetail
					onBack={returnToMcp}
					screen={{ kind: "server", onTools: () => route.go({ kind: "mcp-tools", thing: page.thing }) }}
					workspace={session}
					thing={page.thing}
				/>
			);
		case "mcp-tools":
			return (
				<McpServerDetail
					onBack={() => route.replace({ kind: "mcp-server", thing: page.thing })}
					screen={{ kind: "tools" }}
					workspace={session}
					thing={page.thing}
				/>
			);
		case "mcp-files":
			return <McpFilesDetail onBack={returnToMcp} workspace={session} />;
	}
}

/** Settings opens as a single view inside the session. */
export const loadoutPart = sidePart({
	token: SessionSettingsPart,
	title: messages.message("settings"),
	icon: SettingsIcon,
	component: LoadoutPane,
	route: loadoutRoute,
});
